import test from "node:test";
import assert from "node:assert/strict";
import { buildGameWeeks, labelScheduleWeek } from "../src/schedule.js";

test("groups games into regular-season weeks and labels every playoff round", () => {
  const rows = [
    { season: "2025", game_type: "REG", week: "1", gameday: "2025-09-04", gametime: "20:20" },
    { season: "2025", game_type: "REG", week: "1", gameday: "2025-09-07", gametime: "13:00" },
    { season: "2025", game_type: "REG", week: "19", gameday: "2026-01-01", gametime: "13:00" },
    { season: "2025", game_type: "PRE", week: "1", gameday: "2025-08-01", gametime: "19:00" },
    { season: "2025", game_type: "WC", week: "19", gameday: "2026-01-10", gametime: "16:30" },
    { season: "2025", game_type: "DIV", week: "20", gameday: "2026-01-17", gametime: "16:30" },
    { season: "2025", game_type: "CON", week: "21", gameday: "2026-01-25", gametime: "15:00" },
    { season: "2025", game_type: "SB", week: "22", gameday: "2026-02-08", gametime: "18:30" },
    { season: "2023", game_type: "REG", week: "1", gameday: "2023-09-01", gametime: "19:00" },
  ];

  const weeks = buildGameWeeks(rows, { currentYear: 2025 });

  assert.deepEqual(weeks.map(({ label, week, season_type }) => ({ label, week, season_type })), [
    { label: "Week 1", week: 1, season_type: "REG" },
    { label: "Playoffs · Wild Card", week: 19, season_type: "POST" },
    { label: "Playoffs · Divisional", week: 20, season_type: "POST" },
    { label: "Playoffs · Conference Championships", week: 21, season_type: "POST" },
    { label: "Playoffs · Super Bowl", week: 22, season_type: "POST" },
  ]);
  assert.equal(weeks[0].first_game_at, "2025-09-05T00:20:00.000Z");
});

test("limits regular-season imports to weeks 1–18", () => {
  assert.equal(labelScheduleWeek("REG", 18), "Week 18");
  assert.equal(labelScheduleWeek("REG", 19), "Week 19");
  assert.equal(buildGameWeeks([
    { season: "2026", game_type: "REG", week: "19", gameday: "2026-01-01", gametime: "12:00" },
  ], { currentYear: 2026 }).length, 0);
});
