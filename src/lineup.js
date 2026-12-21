export function getPlayersForTeam(players, positions, team, usedInMonth, selectedPlayerId = "") {
  if (!team) return [];
  return players.filter((player) =>
    player.team === team
    && positions.includes(player.position)
    && (!usedInMonth.has(String(player.id)) || String(player.id) === String(selectedPlayerId)),
  );
}

export function getWeeklySelections(week, picks, profiles, now = Date.now()) {
  const kickoff = Date.parse(week?.first_game_at);
  if (!Number.isFinite(kickoff) || kickoff > now) return null;

  const picksByProfile = new Map();
  for (const pick of picks) {
    const profilePicks = picksByProfile.get(pick.profile_id) || [];
    profilePicks.push(pick);
    picksByProfile.set(pick.profile_id, profilePicks);
  }
  return profiles.map((profile) => ({
    ...profile,
    picks: (picksByProfile.get(profile.id) || []).sort((a, b) => a.slot - b.slot),
  }));
}

export function validateLineup(playerIds, players) {
  if (!Array.isArray(playerIds) || playerIds.length !== 5 || playerIds.some((id) => !id)) {
    return "Choose one quarterback and four players before saving.";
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
    return "Choose a quarterback and eligible players.";
  }
  if (new Set(selected.map((player) => player.team)).size !== 5) {
    return "Choose no more than one player from each NFL team.";
  }
  return null;
}
