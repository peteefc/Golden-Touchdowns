# Golden Touchdowns

A shared NFL touchdown competition for one QB and four attacking players each game week. The app uses Supabase for accounts and shared data. Weekly player scoring can be imported automatically from nflverse.

## Competition rules

- Each lineup has exactly one QB and four RB/WR/TE players.
- Each weekly lineup can include only one player from any NFL team.
- A player can only be selected once per competition month. A game week belongs to the month of its first game's kickoff, using Eastern Time.
- QB passing touchdown: 2 points; QB rushing touchdown: 4 points.
- Other touchdowns: 2 points each.
- A hat trick (three or more touchdowns in a week) earns 5 bonus points.
- Each pick-six thrown by a selected QB costs 5 points.
- Standings show both monthly and overall points.
- A lineup locks at the first game's kickoff for that week.
- Each player's selections for a week are hidden from other players until that first kickoff, then appear on the Weekly selections page and refresh automatically while it is open.

## Set up the shared app

1. Create a Supabase project and open its SQL Editor.
2. Run [`supabase/schema.sql`](supabase/schema.sql). If you already set up the app, run the latest version again to enable automatic roster imports, apply the schedule index and automated-import permissions, and enforce kickoff-gated picks visibility.
3. In **Authentication → URL Configuration**, set the site URL to the deployed app URL. Add the deployed app URL and `http://localhost:8000` as redirect URLs so email confirmation and password reset links can return to the app. Configure email confirmation to match how you want accounts approved.
4. Serve this folder as a static site. For local development, run `python3 -m http.server 8000`.
5. Open the app, expand **Connect competition database**, and enter the project's URL and public anon key. The app saves these values in that browser. Never use a service-role key in the browser.
6. Create an account in the app. In the Supabase SQL Editor, grant the first competition administrator access:

   ```sql
   insert into public.competition_admins (user_id)
   select id from auth.users where lower(email) = lower('admin@example.com');
   ```

7. Sign in as the administrator. The scheduled roster import automatically adds active NFL quarterbacks, running backs, receivers, and tight ends for all 32 teams; the player form remains available for missing players. Game weeks are imported automatically from the NFL schedule feed: regular-season weeks 1–18, followed by Wild Card, Divisional, Conference Championship, and Super Bowl rounds. All signed-in users can see standings.
8. In the repository's **Settings → Secrets and variables → Actions**, add `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` as Actions secrets. The service-role key is only used by the scheduled GitHub Action and must never be added to the app or committed.
9. Enable GitHub Actions. Run **Sync NFL schedule, roster and stats** manually with **Full history** enabled for the initial backfill. The workflow imports the roster and schedule before syncing stats. After that, rosters, schedules, and stats are refreshed daily; stats are re-imported for weeks with games in the last 14 days. Admin-entered stats remain available as a fallback.
10. To publish selections and standings to Google Sheets:
    - In Google Cloud Console, create a project, enable the **Google Sheets API**, then create a service account and download a JSON key.
    - Create a Google spreadsheet and share it with the service account's `client_email` from that JSON file, giving it **Editor** access. Copy the spreadsheet ID from the URL (the text between `/d/` and `/edit`).
    - In the repository's **Settings → Secrets and variables → Actions**, add the spreadsheet ID as the `GOOGLE_SHEET_ID` variable. Add the entire downloaded JSON file contents as the `GOOGLE_SERVICE_ACCOUNT_JSON` secret. Never put this JSON key in the app or commit it.
    - Run **Sync NFL schedule, roster and stats** manually once to test the connection. The daily sync then refreshes the **Weekly Selections**, **Weekly Standings**, **Monthly Standings**, and **Overall Standings** tabs after importing stats. Future-week selections are not exported before kickoff; stats corrections are reflected on later runs.

The importer reads the free, community-maintained [nflverse roster](https://github.com/nflverse/nflverse-data/releases/tag/weekly_rosters), [schedule](https://github.com/nflverse/nflverse-data/releases/tag/schedules), [weekly stats](https://github.com/nflverse/nflverse-data/releases/tag/stats_player), and [play-by-play](https://github.com/nflverse/nflverse-data/releases/tag/pbp) releases. It refreshes passing, rushing, receiving, return/fumble-recovery touchdowns and detects pick-sixes from plays marked as both an interception and a return touchdown. The feed is delayed and can be corrected after games; this is not live or official NFL scoring.

## Local checks

Run the scoring tests with:

```sh
node --test
```

The app and importer use built-in browser and Node.js APIs; no npm packages are required. The database enforces lineup shape, monthly reuse limits, and kickoff locks independently of the browser UI.
