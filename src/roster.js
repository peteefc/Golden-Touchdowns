const eligiblePositions = new Set(["QB", "RB", "WR", "TE"]);

export function buildEligibleRoster(rows, season) {
  const seasonRows = rows.filter((row) =>
    Number(row.season) === Number(season)
    && String(row.game_type).toUpperCase() === "REG"
    && Number.isInteger(Number(row.week))
    && Number(row.week) >= 1
    && eligiblePositions.has(String(row.position).toUpperCase())
    && row.full_name?.trim()
    && row.team?.trim(),
  );
  if (!seasonRows.length) return [];

  const latestWeek = Math.max(...seasonRows.map((row) => Number(row.week)));
  const latestRows = seasonRows.filter((row) =>
    Number(row.week) === latestWeek && String(row.status).toUpperCase() === "ACT",
  );
  const uniquePlayers = new Map();
  for (const row of latestRows) {
    const name = row.full_name.trim();
    const team = row.team.trim().toUpperCase();
    const position = row.position.trim().toUpperCase();
    const playerId = row.gsis_id?.trim() || null;
    const key = playerId || `${name.toLowerCase()}:${team}`;
    uniquePlayers.set(key, {
      nflverse_player_id: playerId,
      name,
      position,
      team,
      active: true,
    });
  }
  return [...uniquePlayers.values()].sort((a, b) =>
    a.team.localeCompare(b.team) || a.position.localeCompare(b.position) || a.name.localeCompare(b.name),
  );
}
