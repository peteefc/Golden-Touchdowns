export function scorePlayer(position, stats) {
  const passing = Number(stats.passing_tds ?? 0);
  const rushing = Number(stats.rushing_tds ?? 0);
  const receiving = Number(stats.receiving_tds ?? 0);
  const other = Number(stats.other_tds ?? 0);
  const pickSixes = Number(stats.pick_sixes_thrown ?? 0);
  const touchdowns = passing + rushing + receiving + other;

  const touchdownPoints = position === "QB"
    ? passing * 2 + rushing * 4 + (receiving + other) * 2
    : touchdowns * 2;
  const hatTrickBonus = touchdowns >= 3 ? 5 : 0;
  const interceptionPenalty = position === "QB" ? pickSixes * 5 : 0;

  return touchdownPoints + hatTrickBonus - interceptionPenalty;
}

export function calculateStandings(profiles, picks, stats, weeks, monthKey = null) {
  const weekById = new Map(weeks.map((week) => [String(week.id), week]));
  const statsByPlayerAndWeek = new Map(
    stats.map((row) => [`${row.game_week_id}:${row.player_id}`, row]),
  );
  const playerById = new Map();
  for (const pick of picks) {
    if (pick.player) playerById.set(String(pick.player.id), pick.player);
  }

  const scores = new Map(profiles.map((profile) => [profile.id, 0]));
  for (const pick of picks) {
    const week = weekById.get(String(pick.game_week_id));
    if (!week || (monthKey && week.month_key !== monthKey)) continue;
    const player = pick.player ?? playerById.get(String(pick.player_id));
    const playerStats = statsByPlayerAndWeek.get(`${pick.game_week_id}:${pick.player_id}`);
    if (!player || !playerStats) continue;
    scores.set(
      pick.profile_id,
      (scores.get(pick.profile_id) ?? 0) + scorePlayer(player.position, playerStats),
    );
  }

  return profiles
    .map((profile) => ({ ...profile, points: scores.get(profile.id) ?? 0 }))
    .sort((a, b) => b.points - a.points || a.display_name.localeCompare(b.display_name))
    .map((row, index, rows) => ({
      ...row,
      rank: index === 0 || row.points !== rows[index - 1].points ? index + 1 : rows[index - 1].rank,
    }));
}
