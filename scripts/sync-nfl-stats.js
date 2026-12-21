import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { buildStatsForWeek, parseCsvStream } from "../src/nflverse.js";

const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/, "");
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const fullHistory = process.env.FULL_HISTORY === "true";

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the workflow environment.");
}

async function supabaseRequest(path, options = {}) {
  const response = await fetch(`${supabaseUrl}${path}`, {
    ...options,
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Supabase request failed (${response.status}): ${text}`);
  return text ? JSON.parse(text) : null;
}

async function downloadCsvRows(url, fields, shouldInclude) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`NFLverse download failed (${response.status}): ${url}`);
  const stream = Readable.fromWeb(response.body).pipe(createGunzip()).setEncoding("utf8");
  let header;
  let fieldIndexes;
  const rows = [];

  for await (const row of parseCsvStream(stream)) {
    if (!header) {
      header = row.map((field, index) => index === 0 ? field.replace(/^\uFEFF/, "") : field);
      const missing = fields.filter((field) => !header.includes(field));
      if (missing.length) throw new Error(`NFLverse CSV is missing required columns: ${missing.join(", ")} (${url})`);
      fieldIndexes = fields.map((field) => header.indexOf(field));
      continue;
    }
    const record = Object.fromEntries(fields.map((field, index) => [field, row[fieldIndexes[index]] ?? ""]));
    if (shouldInclude(record)) rows.push(record);
  }
  return rows;
}

async function upsertStats(rows) {
  const batchSize = 500;
  for (let index = 0; index < rows.length; index += batchSize) {
    const batch = rows.slice(index, index + batchSize);
    await supabaseRequest(
      "/rest/v1/player_stats?on_conflict=game_week_id,player_id",
      {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(batch),
      },
    );
  }
}

const [weeks, players] = await Promise.all([
  supabaseRequest("/rest/v1/game_weeks?select=id,label,season,week,season_type,first_game_at&order=first_game_at.asc"),
  supabaseRequest("/rest/v1/players?select=id,name,position,team,nflverse_player_id&order=name.asc"),
]);

const now = Date.now();
const recentCutoff = now - 14 * 24 * 60 * 60 * 1000;
const eligibleWeeks = weeks.filter((week) => {
  const kickoff = new Date(week.first_game_at).getTime();
  const season = Number(week.season);
  const weekNumber = Number(week.week);
  return week.season != null
    && week.week != null
    && Number.isInteger(season)
    && season >= 1999
    && Number.isInteger(weekNumber)
    && weekNumber >= 1
    && ["REG", "POST"].includes(String(week.season_type).toUpperCase())
    && kickoff <= now
    && (fullHistory || kickoff >= recentCutoff);
});

if (!eligibleWeeks.length) {
  console.log("No completed game weeks are eligible for NFLverse sync.");
  process.exit(0);
}

const weeksBySeason = new Map();
for (const week of eligibleWeeks) {
  const season = Number(week.season);
  weeksBySeason.set(season, [...(weeksBySeason.get(season) || []), week]);
}

let syncedWeeks = 0;
for (const [season, seasonWeeks] of weeksBySeason) {
  const targetWeekKeys = new Set(seasonWeeks.map(
    (week) => `${season}:${week.week}:${String(week.season_type).toUpperCase()}`,
  ));
  const isTargetWeek = (row) => targetWeekKeys.has(
    `${row.season}:${row.week}:${String(row.season_type).toUpperCase()}`,
  );
  const [weeklyRows, playRows] = await Promise.all([
    downloadCsvRows(
      `https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_${season}.csv.gz`,
      ["player_id", "player_name", "player_display_name", "position", "team", "season", "week", "season_type", "passing_tds", "rushing_tds", "receiving_tds", "special_teams_tds", "fumble_recovery_tds"],
      isTargetWeek,
    ),
    downloadCsvRows(
      `https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_${season}.csv.gz`,
      ["season", "week", "season_type", "passer_player_id", "interception", "return_touchdown"],
      (row) => isTargetWeek(row) && row.interception === "1" && row.return_touchdown === "1",
    ),
  ]);

  for (const week of seasonWeeks) {
    const stats = buildStatsForWeek(weeklyRows, playRows, players, week);
    if (stats.length) await upsertStats(stats);
    console.log(`Synced ${week.label} (${season} ${week.season_type} week ${week.week}): ${stats.length} player rows.`);
    syncedWeeks += 1;
  }
}

console.log(`NFLverse sync complete: ${syncedWeeks} game week(s).`);
