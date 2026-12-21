import test from "node:test";
import assert from "node:assert/strict";
import { validateLineup } from "../src/lineup.js";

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
