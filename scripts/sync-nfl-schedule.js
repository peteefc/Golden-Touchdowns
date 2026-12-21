import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { buildGameWeeks } from "../src/schedule.js";
import { parseCsvStream } from "../src/nflverse.js";

const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/, "");
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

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

async function downloadSchedule() {
  const url = "https://github.com/nflverse/nflverse-data/releases/download/schedules/games.csv.gz";
  const response = await fetch(url);
  if (!response.ok) throw new Error(`NFLverse schedule download failed (${response.status}).`);

  const stream = Readable.fromWeb(response.body).pipe(createGunzip()).setEncoding("utf8");
  let header;
  let fieldIndexes;
  const rows = [];
  const fields = ["season", "game_type", "week", "gameday", "gametime"];

  for await (const row of parseCsvStream(stream)) {
    if (!header) {
      header = row.map((field, index) => index === 0 ? field.replace(/^\uFEFF/, "") : field);
      const missing = fields.filter((field) => !header.includes(field));
      if (missing.length) throw new Error(`NFLverse schedule is missing columns: ${missing.join(", ")}.`);
      fieldIndexes = fields.map((field) => header.indexOf(field));
      continue;
    }
    rows.push(Object.fromEntries(fields.map((field, index) => [field, row[fieldIndexes[index]] ?? ""])));
  }
  return rows;
}

const scheduledGames = await downloadSchedule();
const weeks = buildGameWeeks(scheduledGames);
if (!weeks.length) throw new Error("The NFLverse schedule feed contained no current or upcoming game weeks.");

for (let index = 0; index < weeks.length; index += 500) {
  const batch = weeks.slice(index, index + 500);
  await supabaseRequest(
    "/rest/v1/game_weeks?on_conflict=season,week,season_type",
    {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify(batch),
    },
  );
}

console.log(`NFLverse schedule sync complete: ${weeks.length} regular-season and playoff weeks.`);
