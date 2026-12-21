import { calculateStandings } from "./scoring.js";

const updatedAt = (value) => value.toISOString();

function monthLabel(monthKey) {
  const date = new Date(`${monthKey}-02T12:00:00Z`);
  return Number.isNaN(date.getTime())
    ? monthKey
    : date.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

function standingsRows(rows, prefix, timestamp) {
  return rows.map((row) => [...prefix, row.rank, row.display_name, row.points, timestamp]);
}

export function buildSpreadsheetTabs({ profiles, weeks, picks, stats, now = Date.now() }) {
  const timestamp = updatedAt(new Date(now));
  const startedWeeks = weeks
    .filter((week) => {
      const kickoff = Date.parse(week.first_game_at);
      return Number.isFinite(kickoff) && kickoff <= now;
    })
    .sort((a, b) => Date.parse(a.first_game_at) - Date.parse(b.first_game_at));
  const startedWeekIds = new Set(startedWeeks.map((week) => String(week.id)));
  const startedPicks = picks.filter((pick) => startedWeekIds.has(String(pick.game_week_id)));
  const overall = calculateStandings(profiles, startedPicks, stats, startedWeeks);

  const selections = [["Season", "Week", "Game Week", "First Kickoff", "Player", "QB", "Player 1", "Player 2", "Player 3", "Player 4"]];
  const weeklyStandings = [["Season", "Week", "Game Week", "Rank", "Player", "Points", "Updated At"]];
  const picksByWeekAndProfile = new Map();
  for (const pick of startedPicks) {
    const key = `${pick.game_week_id}:${pick.profile_id}`;
    const playerPicks = picksByWeekAndProfile.get(key) || [];
    playerPicks.push(pick);
    picksByWeekAndProfile.set(key, playerPicks);
  }

  for (const week of startedWeeks) {
    for (const profile of profiles) {
      const profilePicks = (picksByWeekAndProfile.get(`${week.id}:${profile.id}`) || [])
        .sort((a, b) => a.slot - b.slot);
      const picksBySlot = new Map(profilePicks.map((pick) => {
        const player = pick.player;
        const playerLabel = player?.name
          ? `${player.name}${player.team ? ` (${player.team})` : ""}`
          : "";
        return [pick.slot, playerLabel];
      }));
      selections.push([
        week.season ?? "",
        week.week ?? "",
        week.label,
        week.first_game_at,
        profile.display_name,
        ...Array.from({ length: 5 }, (_, index) => picksBySlot.get(index + 1) || ""),
      ]);
    }

    const weekRows = calculateStandings(profiles, startedPicks, stats, [week]);
    weeklyStandings.push(...standingsRows(weekRows, [week.season ?? "", week.week ?? "", week.label], timestamp));
  }

  const monthlyStandings = [["Month", "Rank", "Player", "Points", "Updated At"]];
  const monthKeys = [...new Set(startedWeeks.map((week) => week.month_key).filter(Boolean))].sort();
  for (const monthKey of monthKeys) {
    const monthRows = calculateStandings(profiles, startedPicks, stats, startedWeeks, monthKey);
    monthlyStandings.push(...standingsRows(monthRows, [monthLabel(monthKey)], timestamp));
  }

  return [
    { title: "Weekly Selections", values: selections },
    { title: "Weekly Standings", values: weeklyStandings },
    { title: "Monthly Standings", values: monthlyStandings },
    {
      title: "Overall Standings",
      values: [
        ["Rank", "Player", "Points", "Updated At"],
        ...standingsRows(overall, [], timestamp),
      ],
    },
  ];
}
