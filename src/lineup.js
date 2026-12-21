export function getPlayersForTeam(players, positions, team, usedInMonth, selectedPlayerId = "") {
  if (!team) return [];
  return players.filter((player) =>
    player.team === team
    && positions.includes(player.position)
    && (!usedInMonth.has(String(player.id)) || String(player.id) === String(selectedPlayerId)),
  );
}

export function validateLineup(playerIds, players) {
  if (!Array.isArray(playerIds) || playerIds.length !== 5 || playerIds.some((id) => !id)) {
    return "Choose one quarterback and four playmakers before saving.";
  }
  if (new Set(playerIds.map(String)).size !== 5) {
    return "Each of your five picks must be a different player.";
  }

  const selected = playerIds.map((id) => players.find((player) => String(player.id) === String(id)));
  if (selected.some((player) => !player)) return "One or more selected players are no longer available.";
  if (selected.filter((player) => player.position === "QB").length !== 1) {
    return "Choose exactly one quarterback.";
  }
  if (selected.some((player) => !["QB", "RB", "WR", "TE"].includes(player.position))) {
    return "Choose only a quarterback and eligible attacking players.";
  }
  if (new Set(selected.map((player) => player.team)).size !== 5) {
    return "Choose no more than one player from each NFL team.";
  }
  return null;
}
