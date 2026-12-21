import test from "node:test";
import assert from "node:assert/strict";
import { buildEligibleRoster } from "../src/roster.js";

test("builds the player pool from active eligible players on the latest regular-season roster", () => {
  const rows = [
    { season: "2026", game_type: "REG", week: "14", status: "ACT", full_name: "Player One", position: "QB", team: "KC", gsis_id: "id-1" },
    { season: "2026", game_type: "REG", week: "15", status: "ACT", full_name: "Player One", position: "QB", team: "KC", gsis_id: "id-1" },
    { season: "2026", game_type: "REG", week: "15", status: "RES", full_name: "Player Two", position: "RB", team: "KC", gsis_id: "id-2" },
    { season: "2026", game_type: "REG", week: "15", status: "ACT", full_name: "Player Three", position: "DB", team: "KC", gsis_id: "id-3" },
    { season: "2026", game_type: "PRE", week: "3", status: "ACT", full_name: "Player Four", position: "WR", team: "KC", gsis_id: "id-4" },
    { season: "2025", game_type: "REG", week: "18", status: "ACT", full_name: "Player Five", position: "TE", team: "KC", gsis_id: "id-5" },
  ];

  assert.deepEqual(buildEligibleRoster(rows, 2026), [{
    nflverse_player_id: "id-1",
    name: "Player One",
    position: "QB",
    team: "KC",
    active: true,
  }]);
});
