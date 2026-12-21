const playoffRounds = {
  19: "Wild Card",
  20: "Divisional",
  21: "Conference Championships",
  22: "Super Bowl",
};

function toUtcFromEastern(date, time) {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let timestamp = target;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(timestamp));
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const representedAsUtc = Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
    );
    const difference = target - representedAsUtc;
    timestamp += difference;
    if (difference === 0) break;
  }
  return new Date(timestamp).toISOString();
}

export function labelScheduleWeek(gameType, week) {
  if (gameType === "REG") return `Week ${week}`;
  if (playoffRounds[week]) return `Playoffs · ${playoffRounds[week]}`;
  return `Playoffs · Week ${Number(week) - 18}`;
}

export function buildGameWeeks(scheduleRows, { currentYear = new Date().getUTCFullYear() } = {}) {
  const weeks = new Map();
  for (const row of scheduleRows) {
    const season = Number(row.season);
    const week = Number(row.week);
    const gameType = String(row.game_type ?? "").toUpperCase();
    const gameDate = String(row.gameday ?? "");
    const gameTime = String(row.gametime ?? "").trim();
    const regularSeasonWeek = gameType === "REG" && week >= 1 && week <= 18;
    const playoffGame = ["WC", "DIV", "CON", "SB"].includes(gameType);

    if (
      !Number.isInteger(season)
      || season < currentYear - 1
      || season > currentYear + 1
      || !Number.isInteger(week)
      || (!regularSeasonWeek && !playoffGame)
      || !/^\d{4}-\d{2}-\d{2}$/.test(gameDate)
    ) continue;

    const seasonType = gameType === "REG" ? "REG" : "POST";
    const key = `${season}:${week}:${seasonType}`;
    const kickoff = toUtcFromEastern(gameDate, /^\d{2}:\d{2}$/.test(gameTime) ? gameTime : "23:59");
    const current = weeks.get(key);
    if (!current || kickoff < current.first_game_at) {
      weeks.set(key, {
        label: labelScheduleWeek(gameType, week),
        first_game_at: kickoff,
        season,
        week,
        season_type: seasonType,
      });
    }
  }

  return [...weeks.values()].sort((a, b) =>
    a.season - b.season || a.week - b.week || a.season_type.localeCompare(b.season_type),
  );
}
