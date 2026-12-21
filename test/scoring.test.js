import test from "node:test";
import assert from "node:assert/strict";
import { calculateStandings, scorePlayer } from "../src/scoring.js";

test("scores quarterback passing, rushing, hat trick, and pick-six stats", () => {
  assert.equal(scorePlayer("QB", {
    passing_tds: 2,
    rushing_tds: 1,
    receiving_tds: 0,
    pick_sixes_thrown: 1,
  }), 8);
});

test("scores other players at two points per touchdown with a five-point hat trick bonus", () => {
  assert.equal(scorePlayer("WR", { receiving_tds: 3 }), 11);
  assert.equal(scorePlayer("RB", { rushing_tds: 2 }), 4);
  assert.equal(scorePlayer("WR", { other_tds: 3 }), 11);
});

test("counts non-passing quarterback touchdowns toward points and the hat trick", () => {
  assert.equal(scorePlayer("QB", { passing_tds: 2, other_tds: 1 }), 11);
});

test("includes only picks from the requested competition month in monthly standings", () => {
  const profiles = [
    { id: "p1", display_name: "Alex" },
    { id: "p2", display_name: "Sam" },
  ];
  const weeks = [
    { id: 1, month_key: "2026-10" },
    { id: 2, month_key: "2026-11" },
  ];
  const picks = [
    { profile_id: "p1", game_week_id: 1, player_id: 10, player: { id: 10, position: "QB" } },
    { profile_id: "p1", game_week_id: 2, player_id: 10, player: { id: 10, position: "QB" } },
  ];
  const stats = [
    { game_week_id: 1, player_id: 10, passing_tds: 1 },
    { game_week_id: 2, player_id: 10, passing_tds: 3 },
  ];

  const monthly = calculateStandings(profiles, picks, stats, weeks, "2026-11");
  const overall = calculateStandings(profiles, picks, stats, weeks);

  assert.equal(monthly.find((row) => row.id === "p1").points, 11);
  assert.equal(overall.find((row) => row.id === "p1").points, 13);
  assert.equal(monthly.find((row) => row.id === "p2").points, 0);
});
