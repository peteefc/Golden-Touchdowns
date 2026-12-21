import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { buildEligibleRoster } from "../src/roster.js";
import { parseCsvStream } from "../src/nflverse.js";

const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/, "");
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the workflow environment.");
}

async function downloadRoster(season) {
  const url = `https://github.com/nflverse/nflverse-data/releases/download/weekly_rosters/roster_weekly_${season}.csv.gz`;
  const response = await fetch(url);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`NFL roster download failed (${response.status}): ${url}`);

  const stream = Readable.fromWeb(response.body).pipe(createGunzip()).setEncoding("utf8");
  const fields = ["season", "game_type", "week", "status", "full_name", "position", "team", "gsis_id"];
  let header;
  let indexes;
  let latestWeek = 0;
  const latestRows = new Map();

  for await (const row of parseCsvStream(stream)) {
    if (!header) {
      header = row.map((field, index) => index === 0 ? field.replace(/^\uFEFF/, "") : field);
      const missing = fields.filter((field) => !header.includes(field));
      if (missing.length) throw new Error(`NFL roster feed is missing columns: ${missing.join(", ")}.`);
      indexes = fields.map((field) => header.indexOf(field));
      continue;
    }

    const record = Object.fromEntries(fields.map((field, index) => [field, row[indexes[index]] ?? ""]));
    if (
      Number(record.season) !== season
      || record.game_type !== "REG"
      || !["QB", "RB", "WR", "TE"].includes(record.position)
      || !record.full_name.trim()
      || !record.team.trim()
    ) continue;

    const week = Number(record.week);
    if (!Number.isInteger(week) || week < 1 || week > 18) continue;
    if (week > latestWeek) {
      latestWeek = week;
      latestRows.clear();
    }
    if (week !== latestWeek || record.status !== "ACT") continue;
    const key = record.gsis_id || `${record.full_name.toLowerCase()}:${record.team}`;
    latestRows.set(key, record);
  }

  return latestWeek ? [...latestRows.values()] : [];
}

async function syncRoster(players) {
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/sync_player_roster`, {
    method: "POST",
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      p_players: players.map((player) => ({
        nflverse_player_id: player.nflverse_player_id,
        name: player.name,
        position: player.position,
        team: player.team,
        active: player.active,
      })),
    }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Supabase roster sync failed (${response.status}): ${text}`);
  return Number(text);
}

const currentSeason = new Date().getUTCFullYear();
let rosterRows = [];
let rosterSeason;
for (const season of [currentSeason, currentSeason - 1]) {
  rosterRows = await downloadRoster(season) || [];
  if (rosterRows.length) {
    rosterSeason = season;
    break;
  }
}

if (!rosterRows.length) {
  throw new Error(`No weekly NFL roster release was found for ${currentSeason} or ${currentSeason - 1}.`);
}

const players = buildEligibleRoster(rosterRows, rosterSeason);
if (!players.length) throw new Error(`NFL roster feed contained no active eligible players for ${rosterSeason}.`);

const syncedCount = await syncRoster(players);
if (!Number.isInteger(syncedCount) || syncedCount <= 0) {
  throw new Error("Supabase did not report any synced NFL players.");
}
console.log(`NFL roster sync complete: ${syncedCount} active players for ${rosterSeason}.`);
