import test from "node:test";
import assert from "node:assert/strict";
import { buildSpreadsheetTabs } from "../src/sheets.js";

test("exports started weeks, standings, and hides future selections", () => {
  const now = Date.parse("2026-09-11T00:00:00Z");
  const profiles = [
    { id: "p1", display_name: "Alex" },
    { id: "p2", display_name: "Sam" },
  ];
  const weeks = [
    { id: 1, label: "Week 1", first_game_at: "2026-09-10T20:00:00Z", month_key: "2026-09", season: 2026, week: 1 },
    { id: 2, label: "Week 2", first_game_at: "2026-09-17T20:00:00Z", month_key: "2026-09", season: 2026, week: 2 },
  ];
  const picks = [
    { profile_id: "p1", game_week_id: 1, player_id: 11, slot: 1, player: { name: "Quarterback", position: "QB", team: "KC" } },
    { profile_id: "p1", game_week_id: 1, player_id: 12, slot: 2, player: { name: "Receiver", position: "WR", team: "SF" } },
    { profile_id: "p1", game_week_id: 2, player_id: 13, slot: 1, player: { name: "Future QB", position: "QB" } },
  ];
  const stats = [
    { game_week_id: 1, player_id: 11, passing_tds: 1 },
    { game_week_id: 1, player_id: 12, receiving_tds: 2 },
  ];

  const tabs = buildSpreadsheetTabs({ profiles, weeks, picks, stats, now });
  const selections = tabs.find((tab) => tab.title === "Weekly Selections").values;
  const weekly = tabs.find((tab) => tab.title === "Weekly Standings").values;
  const overall = tabs.find((tab) => tab.title === "Overall Standings").values;

  assert.equal(selections.length, 3);
  assert.deepEqual(selections[1].slice(4), ["Alex", "Quarterback (KC)", "Receiver (SF)", "", "", ""]);
  assert.equal(selections.some((row) => row.includes("Future QB")), false);
  assert.equal(weekly.length, 3);
  assert.deepEqual(weekly.slice(1).map((row) => [row[4], row[5]]), [["Alex", 6], ["Sam", 0]]);
  assert.deepEqual(overall.slice(1).map((row) => [row[1], row[2]]), [["Alex", 6], ["Sam", 0]]);
});
