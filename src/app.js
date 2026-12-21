import { calculateStandings } from "./scoring.js";
import { getPlayersForTeam, getWeeklySelections, validateLineup } from "./lineup.js";
import { NFL_TEAMS } from "./teams.js";

const configKey = "golden-touchdowns-supabase";
const sessionKey = "golden-touchdowns-session";
const state = {
  config: JSON.parse(localStorage.getItem(configKey) || "null"),
  session: JSON.parse(localStorage.getItem(sessionKey) || "null"),
  profile: null,
  isAdmin: false,
  weeks: [],
  players: [],
  picks: [],
  stats: [],
  profiles: [],
  selectedWeek: "",
  selectedRevealWeek: "",
  lineupDraftWeek: "",
  lineupDraft: {},
  revealedPicks: [],
  revealError: "",
  refreshingReveal: false,
  signup: false,
  passwordRecoveryToken: "",
};
let revealRefreshQueued = false;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));
const localDateTime = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(undefined, {
    dateStyle: "medium", timeStyle: "short",
  });
};

function showMessage(target, message, isError = false) {
  const element = typeof target === "string" ? $(target) : target;
  element.textContent = message;
  element.classList.toggle("error", isError);
}

function clientError(data, fallback) {
  return data?.msg || data?.message || data?.error_description || data?.error || fallback;
}

function setSession(session) {
  state.session = session;
  if (session) localStorage.setItem(sessionKey, JSON.stringify(session));
  else localStorage.removeItem(sessionKey);
}

async function request(path, options = {}) {
  if (!state.config) throw new Error("Connect the competition database first.");
  const headers = {
    apikey: state.config.key,
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (state.session?.access_token) headers.Authorization = `Bearer ${state.session.access_token}`;
  const response = await fetch(`${state.config.url.replace(/\/$/, "")}${path}`, {
    ...options,
    headers,
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) throw new Error(clientError(data, `Request failed (${response.status}).`));
  return data;
}

async function authRequest(path, body) {
  if (!state.config) throw new Error("Connect the competition database first.");
  const response = await fetch(`${state.config.url.replace(/\/$/, "")}/auth/v1/${path}`, {
    method: "POST",
    headers: { apikey: state.config.key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(clientError(data, "Authentication failed."));
  return data;
}

async function signOut() {
  try {
    if (state.session?.access_token) {
      await request("/auth/v1/logout", { method: "POST" });
    }
  } finally {
    setSession(null);
    state.profile = null;
    renderAuth();
  }
}

function renderAuth() {
  $("#auth-view").classList.remove("hidden");
  $("#app-view").classList.add("hidden");
  $("#account-status").textContent = "";
  $("#auth-form").classList.toggle("hidden", Boolean(state.passwordRecoveryToken));
  $("#password-reset-form").classList.toggle("hidden", !state.passwordRecoveryToken);
  $("#display-name-field").classList.toggle("hidden", !state.signup);
  $("#forgot-password").classList.toggle("hidden", state.signup);
  $("#signup-toggle").textContent = state.signup ? "Back to sign in" : "Create account";
  $("#auth-form").querySelector('button[type="submit"]').textContent = state.signup ? "Create account" : "Sign in";
  $("#signup-toggle").classList.toggle("hidden", Boolean(state.passwordRecoveryToken));
}

function renderApp() {
  $("#auth-view").classList.add("hidden");
  $("#app-view").classList.remove("hidden");
  $("#account-status").textContent = state.profile?.display_name || "";
  $("#welcome-name").textContent = state.profile?.display_name || "player";
  $("#admin-tab").classList.toggle("hidden", !state.isAdmin);
  $("#admin-panel").classList.toggle("hidden", !state.isAdmin);
  if (!state.isAdmin && $("#admin-tab").classList.contains("active")) {
    activatePanel("standings-panel");
  }
  renderWeeks();
  renderLineup();
  renderStandings();
  renderWeeklySelections();
  if (state.isAdmin) renderStatsEditor();
}

function activatePanel(panelId) {
  document.querySelectorAll(".tab").forEach((tab) => tab.classList.toggle("active", tab.dataset.panel === panelId));
  document.querySelectorAll(".tab-panel").forEach((panel) => panel.classList.toggle("hidden", panel.id !== panelId));
  if (panelId === "weekly-picks-panel") void refreshWeeklySelections();
}

function showToast(message) {
  const toast = $("#app-message");
  toast.textContent = message;
  toast.classList.add("visible");
  window.setTimeout(() => toast.classList.remove("visible"), 2800);
}

async function loadCompetition() {
  const [profileRows, admin, weeks, players, picks, stats, profiles] = await Promise.all([
    request(`/rest/v1/profiles?select=id,display_name&id=eq.${encodeURIComponent(state.session.user.id)}&limit=1`),
    request("/rest/v1/rpc/is_competition_admin", { method: "POST", body: "{}" }),
    request("/rest/v1/game_weeks?select=id,label,first_game_at,month_key,season,week,season_type&order=first_game_at.asc"),
    request("/rest/v1/players?select=id,name,position,team,nflverse_player_id&active=eq.true&order=name.asc"),
    request("/rest/v1/picks?select=profile_id,game_week_id,player_id,slot,player:players(id,name,position,team)"),
    request("/rest/v1/player_stats?select=game_week_id,player_id,passing_tds,rushing_tds,receiving_tds,other_tds,pick_sixes_thrown"),
    request("/rest/v1/profiles?select=id,display_name&order=display_name.asc"),
  ]);
  if (!profileRows?.length) throw new Error("Your profile could not be loaded. Ask the competition administrator for help.");
  state.profile = profileRows[0];
  state.isAdmin = admin === true;
  state.weeks = weeks || [];
  state.players = players || [];
  state.picks = picks || [];
  state.stats = stats || [];
  state.profiles = profiles || [];
  if (!state.selectedRevealWeek || !state.weeks.some((week) => String(week.id) === state.selectedRevealWeek)) {
    const latestStarted = [...state.weeks].reverse().find((week) => Date.parse(week.first_game_at) <= Date.now());
    const nextWeek = state.weeks.find((week) => Date.parse(week.first_game_at) > Date.now());
    state.selectedRevealWeek = String(latestStarted?.id ?? nextWeek?.id ?? state.weeks.at(-1)?.id ?? "");
  }
  if (!state.selectedWeek || !state.weeks.some((week) => String(week.id) === state.selectedWeek)) {
    const nextWeek = state.weeks.find((week) => new Date(week.first_game_at).getTime() > Date.now());
    state.selectedWeek = String(nextWeek?.id ?? state.weeks.at(-1)?.id ?? "");
  }
  renderApp();
}

function renderWeeks() {
  const weekOptions = state.weeks.map((week) => (
    `<option value="${escapeHtml(week.id)}">${escapeHtml(week.label)} · ${escapeHtml(week.season || "")} · ${escapeHtml(localDateTime(week.first_game_at))}</option>`
  )).join("");
  $("#week-select").innerHTML = weekOptions || '<option value="">No game weeks yet</option>';
  $("#stats-week-select").innerHTML = weekOptions || '<option value="">No game weeks yet</option>';
  $("#weekly-week-select").innerHTML = weekOptions || '<option value="">No game weeks yet</option>';
  $("#week-select").value = state.selectedWeek;
  $("#stats-week-select").value = state.selectedWeek;
  $("#weekly-week-select").value = state.selectedRevealWeek;
}

function renderLineup() {
  const week = state.weeks.find((item) => String(item.id) === state.selectedWeek);
  const locked = !week || new Date(week.first_game_at).getTime() <= Date.now();
  const currentPicks = state.picks
    .filter((pick) => String(pick.game_week_id) === state.selectedWeek && pick.profile_id === state.profile?.id)
    .sort((a, b) => a.slot - b.slot);
  if (state.lineupDraftWeek !== state.selectedWeek) {
    state.lineupDraftWeek = state.selectedWeek;
    const picksBySlot = new Map(currentPicks.map((pick) => [pick.slot, pick]));
    state.lineupDraft = Object.fromEntries(Array.from({ length: 5 }, (_, index) => {
      const pick = picksBySlot.get(index + 1);
      return [
        index + 1,
        { playerId: pick ? String(pick.player_id) : "", team: pick?.player?.team || "" },
      ];
    }));
  }
  const usedInMonth = new Set(
    state.picks
      .filter((pick) => pick.profile_id === state.profile?.id && state.weeks.some(
        (item) => String(item.id) === String(pick.game_week_id) && item.month_key === week?.month_key &&
          String(item.id) !== state.selectedWeek,
      ))
      .map((pick) => String(pick.player_id)),
  );
  const slots = [
    { title: "Quarterback", positions: ["QB"] },
    ...Array.from({ length: 4 }, (_, index) => ({
      title: `Player ${index + 1}`,
      positions: ["RB", "WR", "TE"],
    })),
  ];
  $("#lineup-slots").innerHTML = slots.map((slot, index) => {
    const slotNumber = index + 1;
    const draft = state.lineupDraft[slotNumber] || { playerId: "", team: "" };
    const eligiblePlayers = state.players.filter((player) => slot.positions.includes(player.position));
    const selectedPlayer = eligiblePlayers.find((player) => String(player.id) === draft.playerId);
    const selectedTeam = selectedPlayer?.team || draft.team;
    const teamOptions = NFL_TEAMS.map(({ code, name }) => {
      const usedByAnotherSlot = Object.entries(state.lineupDraft).some(
        ([otherSlot, selection]) => Number(otherSlot) !== slotNumber && selection.team === code,
      );
      return `<option value="${escapeHtml(code)}" ${code === selectedTeam ? "selected" : ""} ${usedByAnotherSlot && code !== selectedTeam ? "disabled" : ""}>${escapeHtml(name)} (${escapeHtml(code)})${usedByAnotherSlot && code !== selectedTeam ? " · team already used" : ""}</option>`;
    }).join("");
    const choices = getPlayersForTeam(
      eligiblePlayers,
      slot.positions,
      selectedTeam,
      usedInMonth,
      draft.playerId,
    );
    const options = choices.map((player) => {
      const selected = String(player.id) === draft.playerId;
      return `<option value="${escapeHtml(player.id)}" ${selected ? "selected" : ""}>${escapeHtml(player.name)} · ${escapeHtml(player.position)}</option>`;
    }).join("");
    const teamPlaceholder = selectedTeam ? "" : '<option value="" selected disabled>Choose a team</option>';
    const playerPlaceholder = draft.playerId ? "" : `<option value="" selected disabled>${selectedTeam ? (choices.length ? "Choose a player" : "No players loaded — run the NFL roster sync") : "Choose a team first"}</option>`;
    return `<div class="lineup-slot"><span class="slot-number">${slotNumber}</span><label>${escapeHtml(slot.title)} · Team<select class="team-select" data-slot="${slotNumber}" ${locked ? "disabled" : ""}>${teamPlaceholder}${teamOptions}</select></label><label>${escapeHtml(slot.title)} · Player<select class="player-select" data-slot="${slotNumber}" ${locked || !selectedTeam ? "disabled" : ""}>${playerPlaceholder}${options}</select></label></div>`;
  }).join("");
  $("#save-lineup").disabled = locked;
  $("#week-lock-note").textContent = !week
    ? "The competition administrator has not added any weeks yet."
    : locked ? `Lineups closed at ${localDateTime(week.first_game_at)}.` : `Lineups lock at ${localDateTime(week.first_game_at)}.`;
}

function renderWeeklySelections() {
  const week = state.weeks.find((item) => String(item.id) === state.selectedRevealWeek);
  const table = $("#weekly-selections-table");
  if (!week) {
    table.innerHTML = '<p class="empty-state">No game weeks are available yet.</p>';
    return;
  }
  const selections = getWeeklySelections(week, state.revealedPicks, state.profiles);
  if (!selections) {
    table.innerHTML = `<p class="reveal-lock" role="status">Everyone’s selections unlock at the first kickoff: ${escapeHtml(localDateTime(week.first_game_at))}.</p>`;
    return;
  }
  if (state.revealError) {
    table.innerHTML = `<p class="form-message error" role="alert">${escapeHtml(state.revealError)}</p>`;
    return;
  }
  if (!selections.length) {
    table.innerHTML = '<p class="empty-state">No competition players yet.</p>';
    return;
  }

  const pickCells = (picks) => Array.from({ length: 5 }, (_, index) => {
    const pick = picks.find((item) => item.slot === index + 1);
    if (!pick?.player) return '<td class="muted">—</td>';
    return `<td>${escapeHtml(pick.player.name)}<span class="pick-team">${escapeHtml(pick.player.team)} · ${escapeHtml(pick.player.position)}</span></td>`;
  }).join("");
  table.innerHTML = `<p class="reveal-open" role="status">Selections are visible for ${escapeHtml(week.label)}. This board refreshes automatically.</p><div class="table-wrap"><table class="standings-table weekly-picks-table"><thead><tr><th>Player</th><th>QB</th><th>Player 1</th><th>Player 2</th><th>Player 3</th><th>Player 4</th></tr></thead><tbody>${selections.map((entry) => `<tr><td class="selection-owner">${escapeHtml(entry.display_name)}</td>${entry.picks.length ? pickCells(entry.picks) : '<td class="muted" colspan="5">No lineup submitted</td>'}</tr>`).join("")}</tbody></table></div>`;
}

async function refreshWeeklySelections() {
  if (state.refreshingReveal) {
    revealRefreshQueued = true;
    return;
  }
  const week = state.weeks.find((item) => String(item.id) === state.selectedRevealWeek);
  const kickoff = Date.parse(week?.first_game_at);
  if (!Number.isFinite(kickoff) || kickoff > Date.now()) {
    state.revealedPicks = [];
    state.revealError = "";
    renderWeeklySelections();
    return;
  }

  const requestedWeekId = String(week.id);
  state.refreshingReveal = true;
  try {
    const picks = await request(
      `/rest/v1/picks?select=profile_id,game_week_id,player_id,slot,player:players(id,name,position,team)&game_week_id=eq.${encodeURIComponent(week.id)}&order=profile_id.asc,slot.asc`,
    );
    if (state.selectedRevealWeek === requestedWeekId) {
      state.revealedPicks = picks;
      state.revealError = "";
    }
  } catch (error) {
    if (state.selectedRevealWeek === requestedWeekId) {
      state.revealError = `Could not load weekly selections: ${error.message}`;
    }
  } finally {
    state.refreshingReveal = false;
    renderWeeklySelections();
    if (revealRefreshQueued) {
      revealRefreshQueued = false;
      void refreshWeeklySelections();
    }
  }
}

function renderStandings() {
  const monthKeys = [...new Set(state.weeks.map((week) => week.month_key))].sort().reverse();
  const monthFilter = $("#month-filter");
  const oldValue = monthFilter.value;
  monthFilter.innerHTML = monthKeys.map((key) => `<option value="${escapeHtml(key)}">${escapeHtml(new Date(`${key}-02T12:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" }))}</option>`).join("")
    || '<option value="">No results yet</option>';
  if (monthKeys.includes(oldValue)) monthFilter.value = oldValue;
  $("#monthly-title").textContent = monthFilter.value
    ? `${new Date(`${monthFilter.value}-02T12:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" })} table`
    : "Monthly table";
  $("#overall-standings").innerHTML = standingsTable(calculateStandings(state.profiles, state.picks, state.stats, state.weeks));
  $("#monthly-standings").innerHTML = standingsTable(
    calculateStandings(state.profiles, state.picks, state.stats, state.weeks, monthFilter.value || null),
  );
}

function standingsTable(rows) {
  if (!rows.length) return '<p class="empty-state">No players have joined yet.</p>';
  return `<div class="table-wrap"><table class="standings-table"><thead><tr><th>#</th><th>Player</th><th>Points</th></tr></thead><tbody>${rows.map((row) => `<tr><td class="rank ${row.rank === 1 ? "first" : ""}">${row.rank}</td><td>${escapeHtml(row.display_name)}</td><td class="score">${row.points} pts</td></tr>`).join("")}</tbody></table></div>`;
}

function renderStatsEditor() {
  const weekId = $("#stats-week-select").value || state.selectedWeek;
  const statByPlayer = new Map(
    state.stats.filter((row) => String(row.game_week_id) === String(weekId)).map((row) => [String(row.player_id), row]),
  );
  $("#stats-editor").innerHTML = `<div class="table-wrap"><table class="standings-table stats-table"><thead><tr><th>Player</th><th>Pos</th><th>Pass TD</th><th>Rush TD</th><th>Rec TD</th><th>Other TD</th><th>Pick-six</th></tr></thead><tbody>${state.players.map((player) => {
    const row = statByPlayer.get(String(player.id)) || {};
    return `<tr data-player-id="${escapeHtml(player.id)}"><td>${escapeHtml(player.name)} <span class="muted">${escapeHtml(player.team)}</span></td><td>${escapeHtml(player.position)}</td>${["passing_tds", "rushing_tds", "receiving_tds", "other_tds", "pick_sixes_thrown"].map((key) => `<td><input aria-label="${escapeHtml(player.name)} ${escapeHtml(key.replaceAll("_", " "))}" type="number" min="0" max="99" step="1" value="${Number(row[key] || 0)}"></td>`).join("")}</tr>`;
  }).join("")}</tbody></table></div>`;
}

async function saveLineup() {
  const weekId = $("#week-select").value;
  const playerIds = Array.from({ length: 5 }, (_, index) => state.lineupDraft[index + 1]?.playerId || "");
  const validationError = validateLineup(playerIds, state.players);
  if (validationError) {
    showMessage("#lineup-message", validationError, true);
    return;
  }
  const button = $("#save-lineup");
  button.disabled = true;
  try {
    await request("/rest/v1/rpc/save_lineup", {
      method: "POST",
      body: JSON.stringify({ p_week_id: Number(weekId), p_player_ids: playerIds.map(Number) }),
    });
    await loadCompetition();
    showMessage("#lineup-message", "Your lineup is saved. Good luck this week!");
  } catch (error) {
    showMessage("#lineup-message", error.message, true);
  } finally {
    button.disabled = false;
  }
}

function refreshLineupTeamChoices() {
  const target = document.activeElement;
  const slot = Number(target?.dataset.slot);
  if (!slot || !state.lineupDraft[slot]) return;

  if (target.classList.contains("team-select")) {
    state.lineupDraft[slot] = { team: target.value, playerId: "" };
  } else if (target.classList.contains("player-select")) {
    state.lineupDraft[slot].playerId = target.value;
    const player = state.players.find((item) => String(item.id) === target.value);
    state.lineupDraft[slot].team = player?.team || state.lineupDraft[slot].team;
  }
  renderLineup();
}

async function createPlayer(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  try {
    await request("/rest/v1/players", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        name: values.get("name").trim(),
        position: values.get("position"),
        team: values.get("team").trim().toUpperCase(),
        nflverse_player_id: String(values.get("nflverse_player_id")).trim() || null,
      }),
    });
    form.reset();
    await loadCompetition();
    showMessage("#admin-message", "Player added to the pool.");
  } catch (error) {
    showMessage("#admin-message", error.message, true);
  }
}

async function saveStats() {
  const weekId = $("#stats-week-select").value;
  if (!weekId) {
    showMessage("#admin-message", "Wait for the automatic schedule sync to add a game week.", true);
    return;
  }
  const rows = [...$("#stats-editor").querySelectorAll("tbody tr")].map((row) => {
    const [passing, rushing, receiving, other, pickSixes] = [...row.querySelectorAll("input")].map((input) => Number(input.value));
    return {
      game_week_id: Number(weekId),
      player_id: Number(row.dataset.playerId),
      passing_tds: passing,
      rushing_tds: rushing,
      receiving_tds: receiving,
      other_tds: other,
      pick_sixes_thrown: pickSixes,
    };
  });
  if (rows.some((row) => Object.values(row).some((value) => !Number.isInteger(value) || value < 0))) {
    showMessage("#admin-message", "Stat totals must be non-negative whole numbers.", true);
    return;
  }
  try {
    await request("/rest/v1/player_stats?on_conflict=game_week_id,player_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(rows),
    });
    state.stats = await request("/rest/v1/player_stats?select=game_week_id,player_id,passing_tds,rushing_tds,receiving_tds,other_tds,pick_sixes_thrown");
    renderStandings();
    showMessage("#admin-message", "Weekly stats saved and standings updated.");
  } catch (error) {
    showMessage("#admin-message", error.message, true);
  }
}

$("#signup-toggle").addEventListener("click", () => {
  state.signup = !state.signup;
  showMessage("#auth-message", "");
  renderAuth();
});

$("#forgot-password").addEventListener("click", async () => {
  const email = $("#auth-form").elements.email.value.trim();
  if (!email) {
    showMessage("#auth-message", "Enter your email address first, then choose Forgot password.", true);
    $("#auth-form").elements.email.focus();
    return;
  }
  const button = $("#forgot-password");
  button.disabled = true;
  showMessage("#auth-message", "");
  try {
    const redirectTo = `${window.location.origin}${window.location.pathname}`;
    await authRequest(`recover?redirect_to=${encodeURIComponent(redirectTo)}`, { email });
    showMessage("#auth-message", "If an account exists for that email, a password reset link is on its way.");
  } catch (error) {
    showMessage("#auth-message", error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("#password-reset-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const values = new FormData(event.currentTarget);
  const password = String(values.get("password"));
  const confirmation = String(values.get("confirm_password"));
  if (password !== confirmation) {
    showMessage("#reset-message", "The passwords do not match.", true);
    return;
  }
  if (!state.config || !state.passwordRecoveryToken) {
    showMessage("#reset-message", "The reset link is invalid or expired. Request a new one and try again.", true);
    return;
  }

  const button = event.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  showMessage("#reset-message", "");
  try {
    const response = await fetch(`${state.config.url.replace(/\/$/, "")}/auth/v1/user`, {
      method: "PUT",
      headers: {
        apikey: state.config.key,
        Authorization: `Bearer ${state.passwordRecoveryToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ password }),
    });
    const text = await response.text();
    let data;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!response.ok) throw new Error(clientError(data, `Password update failed (${response.status}).`));

    state.passwordRecoveryToken = "";
    setSession(null);
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    event.currentTarget.reset();
    renderAuth();
    showMessage("#auth-message", "Your password has been updated. Sign in with your new password.");
  } catch (error) {
    showMessage("#reset-message", error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("#config-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const values = new FormData(event.currentTarget);
  const url = String(values.get("url")).trim().replace(/\/$/, "");
  const key = String(values.get("key")).trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) {
    showMessage("#auth-message", "Enter a valid Supabase project URL.", true);
    return;
  }
  state.config = { url, key };
  localStorage.setItem(configKey, JSON.stringify(state.config));
  showMessage("#auth-message", "Connection saved. You can now sign in or create an account.");
});

$("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const email = String(values.get("email")).trim();
  const password = String(values.get("password"));
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  showMessage("#auth-message", "");
  try {
    if (state.signup) {
      const displayName = String(values.get("display_name")).trim();
      if (!displayName) throw new Error("Choose a display name to create your account.");
      const data = await authRequest("signup", {
        email,
        password,
        data: { display_name: displayName },
      });
      if (data.access_token) {
        setSession(data);
        await loadCompetition();
        return;
      }
      state.signup = false;
      renderAuth();
      showMessage("#auth-message", "Account created. Check your email to confirm it, then sign in.");
    } else {
      const data = await authRequest("token?grant_type=password", { email, password });
      setSession(data);
      await loadCompetition();
    }
  } catch (error) {
    setSession(null);
    renderAuth();
    showMessage("#auth-message", error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("#signout-button").addEventListener("click", () => signOut().catch((error) => showToast(error.message)));
$("#save-lineup").addEventListener("click", saveLineup);
$("#week-select").addEventListener("change", (event) => {
  state.selectedWeek = event.target.value;
  state.lineupDraftWeek = "";
  renderLineup();
});
$("#weekly-week-select").addEventListener("change", (event) => {
  state.selectedRevealWeek = event.target.value;
  state.revealedPicks = [];
  state.revealError = "";
  renderWeeklySelections();
  void refreshWeeklySelections();
});
$("#lineup-slots").addEventListener("change", refreshLineupTeamChoices);
$("#month-filter").addEventListener("change", renderStandings);
$("#stats-week-select").addEventListener("change", renderStatsEditor);
$("#player-form").addEventListener("submit", createPlayer);
$("#save-stats").addEventListener("click", saveStats);
document.querySelectorAll(".tab").forEach((tab) => tab.addEventListener("click", () => activatePanel(tab.dataset.panel)));
window.setInterval(() => {
  if (!$("#app-view").classList.contains("hidden") && !$("#weekly-picks-panel").classList.contains("hidden")) {
    void refreshWeeklySelections();
  }
}, 30_000);

async function start() {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  if (hash.get("type") === "recovery") {
    state.passwordRecoveryToken = hash.get("access_token") || "";
    renderAuth();
    if (!state.passwordRecoveryToken) {
      showMessage("#auth-message", "This password reset link is invalid or expired. Request a new one.", true);
    }
    if (!state.config) {
      showMessage("#reset-message", "Connect your competition database to finish resetting your password.", true);
    }
    return;
  }
  if (!state.config) {
    renderAuth();
    return;
  }
  const configForm = $("#config-form");
  configForm.elements.url.value = state.config.url;
  configForm.elements.key.value = state.config.key;
  if (!state.session?.access_token) {
    renderAuth();
    return;
  }
  try {
    await loadCompetition();
  } catch (error) {
    setSession(null);
    renderAuth();
    showMessage("#auth-message", error.message, true);
  }
}

start();
