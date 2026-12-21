function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function normalizeTeam(value) {
  return String(value ?? "").trim().toUpperCase();
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (field.length || row.length) {
    row.push(field.replace(/\r$/, ""));
    rows.push(row);
  }
  return rows;
}

export async function* parseCsvStream(chunks) {
  let row = [];
  let field = "";
  let quoted = false;
  let pendingQuote = false;

  for await (const chunk of chunks) {
    const text = String(chunk);
    for (const character of text) {
      if (pendingQuote) {
        if (character === '"') {
          field += '"';
          pendingQuote = false;
          continue;
        }
        quoted = false;
        pendingQuote = false;
      }

      if (quoted) {
        if (character === '"') pendingQuote = true;
        else field += character;
      } else if (character === '"' && field.length === 0) {
        quoted = true;
      } else if (character === ",") {
        row.push(field);
        field = "";
      } else if (character === "\n") {
        row.push(field.replace(/\r$/, ""));
        yield row;
        row = [];
        field = "";
      } else {
        field += character;
      }
    }
  }

  if (field.length || row.length) {
    row.push(field.replace(/\r$/, ""));
    yield row;
  }
}

export function csvObjects(text) {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  const columns = header.map((name, index) => index === 0 ? name.replace(/^\uFEFF/, "") : name);
  return rows
    .filter((row) => row.some((value) => value !== ""))
    .map((row) => Object.fromEntries(columns.map((column, index) => [column, row[index] ?? ""])));
}

function toCount(value) {
  const count = Number(value);
  return Number.isInteger(count) && count > 0 ? count : 0;
}

function makePlayerMatcher(players) {
  const byFeedId = new Map();
  const byNameAndTeam = new Map();
  const byName = new Map();

  for (const player of players) {
    if (player.nflverse_player_id) byFeedId.set(String(player.nflverse_player_id), player);
    const nameKey = normalizeText(player.name);
    const nameTeamKey = `${nameKey}:${normalizeTeam(player.team)}`;
    byNameAndTeam.set(nameTeamKey, [...(byNameAndTeam.get(nameTeamKey) || []), player]);
    byName.set(nameKey, [...(byName.get(nameKey) || []), player]);
  }

  return (row) => {
    const feedId = String(row.player_id ?? "");
    if (feedId && byFeedId.has(feedId)) return byFeedId.get(feedId);

    const name = normalizeText(row.player_display_name || row.player_name);
    const position = String(row.position ?? "").toUpperCase();
    const candidates = byNameAndTeam.get(`${name}:${normalizeTeam(row.team)}`) || [];
    const teamMatch = candidates.filter((player) => !position || player.position === position);
    if (teamMatch.length === 1) return teamMatch[0];

    const nameCandidates = (byName.get(name) || []).filter(
      (player) => !position || player.position === position,
    );
    return nameCandidates.length === 1 ? nameCandidates[0] : null;
  };
}

export function buildStatsForWeek(weeklyRows, playRows, players, gameWeek) {
  const results = new Map();
  const ensureStats = (player) => {
    const key = String(player.id);
    if (!results.has(key)) {
      results.set(key, {
        game_week_id: Number(gameWeek.id),
        player_id: Number(player.id),
        passing_tds: 0,
        rushing_tds: 0,
        receiving_tds: 0,
        other_tds: 0,
        pick_sixes_thrown: 0,
      });
    }
    return results.get(key);
  };
  const matchPlayer = makePlayerMatcher(players);
  const feedIdToPlayer = new Map();
  const sameWeek = (row) =>
    Number(row.season) === Number(gameWeek.season) &&
    Number(row.week) === Number(gameWeek.week) &&
    String(row.season_type).toUpperCase() === String(gameWeek.season_type).toUpperCase();

  for (const row of weeklyRows) {
    if (!sameWeek(row)) continue;
    const player = matchPlayer(row);
    if (!player) continue;

    const stats = ensureStats(player);
    const feedId = String(row.player_id ?? "");
    if (feedId) feedIdToPlayer.set(feedId, player);
    stats.passing_tds += toCount(row.passing_tds);
    stats.rushing_tds += toCount(row.rushing_tds);
    stats.receiving_tds += toCount(row.receiving_tds);
    stats.other_tds += toCount(row.special_teams_tds) + toCount(row.fumble_recovery_tds);
  }

  for (const row of playRows) {
    if (!sameWeek(row) || toCount(row.interception) === 0 || toCount(row.return_touchdown) === 0) continue;
    const passerId = String(row.passer_player_id ?? "");
    if (!passerId) continue;
    const player = feedIdToPlayer.get(passerId)
      || players.find((candidate) => candidate.nflverse_player_id && String(candidate.nflverse_player_id) === passerId);
    if (!player) continue;
    ensureStats(player).pick_sixes_thrown += 1;
  }

  return [...results.values()];
}
