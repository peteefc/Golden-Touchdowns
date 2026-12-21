import { createSign } from "node:crypto";
import { buildSpreadsheetTabs } from "../src/sheets.js";

const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/, "");
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const spreadsheetId = process.env.GOOGLE_SHEET_ID;
const serviceAccountJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
const googleScope = "https://www.googleapis.com/auth/spreadsheets";
const pageSize = 1000;

async function supabaseRequest(path) {
  const response = await fetch(`${supabaseUrl}${path}`, {
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Supabase request failed (${response.status}): ${text}`);
  return text ? JSON.parse(text) : null;
}

async function fetchAllRows(path) {
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const separator = path.includes("?") ? "&" : "?";
    const page = await supabaseRequest(`${path}${separator}limit=${pageSize}&offset=${offset}`);
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

function encodeBase64Url(value) {
  return Buffer.from(value).toString("base64url");
}

async function getGoogleAccessToken(serviceAccount) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const unsignedToken = [
    encodeBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT" })),
    encodeBase64Url(JSON.stringify({
      iss: serviceAccount.client_email,
      scope: googleScope,
      aud: serviceAccount.token_uri,
      iat: issuedAt,
      exp: issuedAt + 3600,
    })),
  ].join(".");
  const signer = createSign("RSA-SHA256");
  signer.update(unsignedToken);
  const assertion = `${unsignedToken}.${signer.sign(serviceAccount.private_key, "base64url")}`;
  const response = await fetch(serviceAccount.token_uri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`Google authentication failed (${response.status}): ${data.error_description || data.error}`);
  return data.access_token;
}

async function googleRequest(accessToken, path, options = {}) {
  const response = await fetch(`https://sheets.googleapis.com/v4/${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Google Sheets request failed (${response.status}): ${text}`);
  return text ? JSON.parse(text) : null;
}

async function ensureWorksheets(accessToken) {
  const metadata = await googleRequest(
    accessToken,
    `spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title)`,
  );
  const existingTitles = new Set((metadata.sheets || []).map((sheet) => sheet.properties.title));
  const missingTitles = ["Weekly Selections", "Weekly Standings", "Monthly Standings", "Overall Standings"]
    .filter((title) => !existingTitles.has(title));
  if (missingTitles.length) {
    await googleRequest(accessToken, `spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({
        requests: missingTitles.map((title) => ({ addSheet: { properties: { title } } })),
      }),
    });
  }
}

async function writeWorksheets(accessToken, tabs) {
  const sheetId = encodeURIComponent(spreadsheetId);
  const ranges = tabs.map(({ title }) => `'${title}'!A:Z`);
  await googleRequest(accessToken, `spreadsheets/${sheetId}/values:batchClear`, {
    method: "POST",
    body: JSON.stringify({ ranges }),
  });
  await googleRequest(accessToken, `spreadsheets/${sheetId}/values:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({
      valueInputOption: "RAW",
      data: tabs.map(({ title, values }) => ({
        range: `'${title}'!A1`,
        majorDimension: "ROWS",
        values,
      })),
    }),
  });
}

async function exportCompetition() {
  if (!spreadsheetId && !serviceAccountJson) {
    console.log("Google Sheets export is not configured; skipping.");
    return;
  }
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the workflow environment.");
  }
  if (!spreadsheetId || !serviceAccountJson) {
    throw new Error("Set both GOOGLE_SHEET_ID and GOOGLE_SERVICE_ACCOUNT_JSON to enable the spreadsheet export.");
  }

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(serviceAccountJson);
  } catch {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON must contain the service account JSON.");
  }
  if (!serviceAccount.client_email || !serviceAccount.private_key || !serviceAccount.token_uri) {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is missing client_email, private_key, or token_uri.");
  }

  const [profiles, weeks, picks, stats] = await Promise.all([
    fetchAllRows("/rest/v1/profiles?select=id,display_name&order=id.asc"),
    fetchAllRows("/rest/v1/game_weeks?select=id,label,first_game_at,month_key,season,week&order=first_game_at.asc"),
    fetchAllRows("/rest/v1/picks?select=profile_id,game_week_id,player_id,slot,player:players(name,team)&order=game_week_id.asc,profile_id.asc,slot.asc"),
    fetchAllRows("/rest/v1/player_stats?select=game_week_id,player_id,passing_tds,rushing_tds,receiving_tds,other_tds,pick_sixes_thrown&order=game_week_id.asc,player_id.asc"),
  ]);
  const tabs = buildSpreadsheetTabs({ profiles, weeks, picks, stats });
  const accessToken = await getGoogleAccessToken(serviceAccount);
  await ensureWorksheets(accessToken);
  await writeWorksheets(accessToken, tabs);
  console.log(`Google Sheets export complete: ${weeks.length} game weeks, ${profiles.length} players.`);
}

await exportCompetition();
