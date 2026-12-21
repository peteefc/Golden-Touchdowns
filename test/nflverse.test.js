import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { buildStatsForWeek, csvObjects, parseCsvStream } from "../src/nflverse.js";

test("parses quoted CSV fields, commas, escaped quotes, and embedded newlines", () => {
  assert.deepEqual(csvObjects('name,description\r\nPlayer,"A catch, then ""score""\nnext line"\r\n'), [
    { name: "Player", description: 'A catch, then "score"\nnext line' },
  ]);
});

test("parses streamed CSV across chunk and quoted-field boundaries", async () => {
  const chunks = Readable.from([
    'name,description\r\nPlayer,"A catch, ',
    'then ""score""\nnext line"\r\n',
  ]);
  const rows = [];
  for await (const row of parseCsvStream(chunks)) rows.push(row);
  assert.deepEqual(rows, [
    ["name", "description"],
    ["Player", 'A catch, then "score"\nnext line'],
  ]);
});

test("imports touchdowns and only counts interceptions returned for touchdowns", () => {
  const players = [
    { id: 1, name: "Casey Quarterback", position: "QB", team: "KC", nflverse_player_id: "qb-id" },
    { id: 2, name: "Jordan Receiver", position: "WR", team: "BUF", nflverse_player_id: null },
  ];
  const weeklyRows = [
    {
      player_id: "qb-id", player_display_name: "Casey Quarterback", position: "QB",
      team: "KC", season: "2026", week: "1", season_type: "REG",
      passing_tds: "2", rushing_tds: "1", receiving_tds: "0",
    },
    {
      player_id: "wr-id", player_display_name: "Jordan Receiver", position: "WR",
      team: "BUF", season: "2026", week: "1", season_type: "REG",
      passing_tds: "0", rushing_tds: "0", receiving_tds: "3",
      special_teams_tds: "1", fumble_recovery_tds: "0",
    },
    {
      player_id: "qb-id", player_display_name: "Casey Quarterback", position: "QB",
      team: "KC", season: "2026", week: "2", season_type: "REG",
      passing_tds: "9", rushing_tds: "0", receiving_tds: "0",
    },
  ];
  const playRows = [
    { season: "2026", week: "1", season_type: "REG", passer_player_id: "qb-id", interception: "1", return_touchdown: "1" },
    { season: "2026", week: "1", season_type: "REG", passer_player_id: "qb-id", interception: "1", return_touchdown: "0" },
    { season: "2026", week: "2", season_type: "REG", passer_player_id: "qb-id", interception: "1", return_touchdown: "1" },
  ];

  const stats = buildStatsForWeek(weeklyRows, playRows, players, {
    id: 10, season: 2026, week: 1, season_type: "REG",
  });

  assert.deepEqual(stats, [
    { game_week_id: 10, player_id: 1, passing_tds: 2, rushing_tds: 1, receiving_tds: 0, other_tds: 0, pick_sixes_thrown: 1 },
    { game_week_id: 10, player_id: 2, passing_tds: 0, rushing_tds: 0, receiving_tds: 3, other_tds: 1, pick_sixes_thrown: 0 },
  ]);

  assert.deepEqual(buildStatsForWeek(
    [{ player_id: "unmatched", player_display_name: "Unknown Player", position: "WR", team: "NYG", season: "2026", week: "1", season_type: "REG" }],
    [],
    players,
    { id: 11, season: 2026, week: 1, season_type: "REG" },
  ), []);
});
