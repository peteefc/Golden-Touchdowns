# Golden Touchdowns

A shared NFL touchdown competition for one QB and four attacking players each game week. The app uses Supabase for accounts and shared data; player and game statistics are entered by a competition administrator.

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

## Set up the shared app

1. Create a Supabase project and open its SQL Editor.
2. Run [`supabase/schema.sql`](supabase/schema.sql).
3. In **Authentication → URL Configuration**, set the site URL to the deployed app URL. For local development, add `http://localhost:8000` as a redirect URL. Configure email confirmation to match how you want accounts approved.
4. Serve this folder as a static site. For local development, run `python3 -m http.server 8000`.
5. Open the app, expand **Connect competition database**, and enter the project's URL and public anon key. The app saves these values in that browser. Never use a service-role key in the browser.
6. Create an account in the app. In the Supabase SQL Editor, grant the first competition administrator access:

   ```sql
   insert into public.competition_admins (user_id)
   select id from auth.users where lower(email) = lower('admin@example.com');
   ```

7. Sign in as the administrator, add game weeks and the eligible player pool, then enter weekly stats after games are complete. All signed-in users can see standings.

## Local checks

Run the scoring tests with:

```sh
node --test
```

The app is dependency-free and uses Supabase Auth and PostgREST directly. The database enforces lineup shape, monthly reuse limits, and kickoff locks independently of the browser UI.
