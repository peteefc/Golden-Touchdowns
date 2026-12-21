import test from "node:test";
import assert from "node:assert/strict";
import { getPlayersForTeam, validateLineup } from "../src/lineup.js";
import { NFL_TEAMS } from "../src/teams.js";

const roster = [
  { id: 1, position: "QB", team: "KC" },
  { id: 2, position: "RB", team: "SF" },
  { id: 3, position: "WR", team: "BUF" },
  { id: 4, position: "TE", team: "PHI" },
  { id: 5, position: "WR", team: "DAL" },
  { id: 6, position: "RB", team: "KC" },
];

test("accepts a lineup with one player from each NFL team", () => {
  assert.equal(validateLineup([1, 2, 3, 4, 5], roster), null);
});

test("rejects multiple players from the same NFL team in one lineup", () => {
  assert.equal(
    validateLineup([1, 2, 3, 4, 6], roster),
    "Choose no more than one player from each NFL team.",
  );
});

test("filters the player dropdown by selected team and slot positions", () => {
  assert.deepEqual(
    getPlayersForTeam(roster, ["RB", "WR", "TE"], "SF", new Set()).map((player) => player.id),
    [2],
  );
});

test("lists every NFL team for selection", () => {
  assert.equal(NFL_TEAMS.length, 32);
  assert.equal(new Set(NFL_TEAMS.map((team) => team.code)).size, 32);
  assert.ok(NFL_TEAMS.some((team) => team.code === "KC" && team.name === "Kansas City Chiefs"));
});

test("hides players already used this month except the slot's current pick", () => {
  const usedPlayers = new Set(["2", "3"]);
  assert.deepEqual(
    getPlayersForTeam(roster, ["RB", "WR", "TE"], "SF", usedPlayers).map((player) => player.id),
    [],
  );
  assert.deepEqual(
    getPlayersForTeam(roster, ["RB", "WR", "TE"], "SF", usedPlayers, "2").map((player) => player.id),
    [2],
  );
});
