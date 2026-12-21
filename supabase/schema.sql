create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  created_at timestamptz not null default now()
);

create table if not exists public.competition_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table if not exists public.game_weeks (
  id bigint generated always as identity primary key,
  label text not null check (char_length(label) between 1 and 40),
  first_game_at timestamptz not null,
  season integer,
  week integer,
  season_type text check (season_type in ('REG', 'POST')),
  month_key text not null,
  created_at timestamptz not null default now()
);

alter table public.game_weeks add column if not exists season integer;
alter table public.game_weeks add column if not exists week integer;
alter table public.game_weeks add column if not exists season_type text;
create unique index if not exists game_weeks_season_week_type_key
  on public.game_weeks (season, week, season_type);

create table if not exists public.players (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 1 and 80),
  position text not null check (position in ('QB', 'RB', 'WR', 'TE')),
  team text not null check (char_length(team) between 2 and 3),
  nflverse_player_id text unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (name, team)
);

alter table public.players add column if not exists nflverse_player_id text;
create unique index if not exists players_nflverse_player_id_key
  on public.players (nflverse_player_id);

create or replace function public.sync_player_roster(p_players jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  incoming record;
  matched_player_id bigint;
  synced_count integer := 0;
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'Only the scheduled NFL roster importer can sync the player pool.';
  end if;
  if jsonb_typeof(p_players) is distinct from 'array' then
    raise exception 'The NFL player roster must be a JSON array.';
  end if;
  if jsonb_array_length(p_players) = 0 then
    raise exception 'The NFL player roster cannot be empty.';
  end if;

  update public.players
  set active = false
  where nflverse_player_id is not null;

  for incoming in
    select distinct on (
      coalesce(nullif(btrim(roster.nflverse_player_id), ''), lower(btrim(roster.name)) || ':' || upper(btrim(roster.team)))
    )
      nullif(btrim(roster.nflverse_player_id), '') as nflverse_player_id,
      btrim(roster.name) as name,
      upper(btrim(roster.position)) as position,
      upper(btrim(roster.team)) as team
    from jsonb_to_recordset(p_players) as roster(
      nflverse_player_id text,
      name text,
      position text,
      team text,
      active boolean
    )
    where roster.active is true
      and nullif(btrim(roster.name), '') is not null
      and upper(btrim(roster.position)) in ('QB', 'RB', 'WR', 'TE')
      and upper(btrim(roster.team)) in (
        'ARI', 'ATL', 'BAL', 'BUF', 'CAR', 'CHI', 'CIN', 'CLE',
        'DAL', 'DEN', 'DET', 'GB', 'HOU', 'IND', 'JAX', 'KC',
        'LA', 'LAC', 'LV', 'MIA', 'MIN', 'NE', 'NO', 'NYG',
        'NYJ', 'PHI', 'PIT', 'SEA', 'SF', 'TB', 'TEN', 'WAS'
      )
    order by coalesce(
      nullif(btrim(roster.nflverse_player_id), ''),
      lower(btrim(roster.name)) || ':' || upper(btrim(roster.team))
    )
  loop
    matched_player_id := null;

    if incoming.nflverse_player_id is not null then
      select id into matched_player_id
      from public.players
      where nflverse_player_id = incoming.nflverse_player_id;
    end if;

    if matched_player_id is null then
      select id into matched_player_id
      from public.players
      where nflverse_player_id is null
        and lower(btrim(name)) = lower(incoming.name)
        and upper(team) = incoming.team;
    end if;

    if matched_player_id is null then
      insert into public.players (name, position, team, nflverse_player_id, active)
      values (incoming.name, incoming.position, incoming.team, incoming.nflverse_player_id, true);
    else
      update public.players
      set name = incoming.name,
          position = incoming.position,
          team = incoming.team,
          nflverse_player_id = coalesce(incoming.nflverse_player_id, nflverse_player_id),
          active = true
      where id = matched_player_id;
    end if;

    synced_count := synced_count + 1;
  end loop;

  if synced_count = 0 then
    raise exception 'The NFL player roster contained no eligible players.';
  end if;
  return synced_count;
end;
$$;

revoke all on function public.sync_player_roster(jsonb) from public, anon, authenticated;
grant execute on function public.sync_player_roster(jsonb) to service_role;

create table if not exists public.picks (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  game_week_id bigint not null references public.game_weeks (id) on delete cascade,
  player_id bigint not null references public.players (id),
  slot smallint not null check (slot between 1 and 5),
  primary key (profile_id, game_week_id, slot),
  unique (profile_id, game_week_id, player_id)
);

create table if not exists public.player_stats (
  game_week_id bigint not null references public.game_weeks (id) on delete cascade,
  player_id bigint not null references public.players (id),
  passing_tds integer not null default 0 check (passing_tds >= 0),
  rushing_tds integer not null default 0 check (rushing_tds >= 0),
  receiving_tds integer not null default 0 check (receiving_tds >= 0),
  other_tds integer not null default 0 check (other_tds >= 0),
  pick_sixes_thrown integer not null default 0 check (pick_sixes_thrown >= 0),
  primary key (game_week_id, player_id)
);

alter table public.player_stats add column if not exists other_tds integer not null default 0;

create or replace function public.set_game_week_month_key()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.month_key := to_char(new.first_game_at at time zone 'America/New_York', 'YYYY-MM');
  return new;
end;
$$;

drop trigger if exists set_game_week_month_key on public.game_weeks;
create trigger set_game_week_month_key
  before insert or update of first_game_at on public.game_weeks
  for each row execute procedure public.set_game_week_month_key();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
      split_part(new.email, '@', 1)
    )
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create or replace function public.is_competition_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.competition_admins
    where user_id = (select auth.uid())
  );
$$;

create or replace function public.save_lineup(p_week_id bigint, p_player_ids bigint[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  target_month text;
  selected_count integer;
  quarterback_count integer;
  player_count integer;
  team_count integer;
begin
  if current_user_id is null then
    raise exception 'Sign in before saving a lineup.';
  end if;

  if p_player_ids is null or cardinality(p_player_ids) <> 5 then
    raise exception 'A lineup must contain exactly five players.';
  end if;
  if (select count(distinct player_id) from unnest(p_player_ids) as selected(player_id)) <> 5 then
    raise exception 'Each player can only appear once in a lineup.';
  end if;

  perform pg_advisory_xact_lock(hashtext(current_user_id::text));

  select month_key into target_month
  from public.game_weeks
  where id = p_week_id and first_game_at > now();
  if target_month is null then
    raise exception 'This game week is missing or lineups are locked.';
  end if;

  select count(*), count(*) filter (where position = 'QB'), count(distinct upper(team))
  into player_count, quarterback_count, team_count
  from public.players
  where id = any(p_player_ids) and active;
  if player_count <> 5 or quarterback_count <> 1 then
    raise exception 'Select one active quarterback and four active players.';
  end if;
  if team_count <> 5 then
    raise exception 'Select no more than one player from each NFL team.';
  end if;

  select count(*) into selected_count
  from public.picks p
  join public.game_weeks w on w.id = p.game_week_id
  where p.profile_id = current_user_id
    and p.game_week_id <> p_week_id
    and w.month_key = target_month
    and p.player_id = any(p_player_ids);
  if selected_count > 0 then
    raise exception 'A selected player has already been used this month.';
  end if;

  delete from public.picks
  where profile_id = current_user_id and game_week_id = p_week_id;

  insert into public.picks (profile_id, game_week_id, player_id, slot)
  select current_user_id, p_week_id, player_id, ordinality::smallint
  from unnest(p_player_ids) with ordinality as selected(player_id, ordinality);
end;
$$;

revoke all on function public.save_lineup(bigint, bigint[]) from public;
grant execute on function public.save_lineup(bigint, bigint[]) to authenticated;

revoke all on function public.is_competition_admin() from public;
grant execute on function public.is_competition_admin() to authenticated;

grant select on public.profiles to authenticated;
grant select on public.competition_admins to authenticated;
grant select, insert, update, delete on public.game_weeks to authenticated;
grant select, insert, update, delete on public.players to authenticated;
grant select on public.picks to authenticated;
grant select, insert, update, delete on public.player_stats to authenticated;
grant usage, select on all sequences in schema public to authenticated;

grant select on public.profiles to service_role;
grant select on public.competition_admins to service_role;
grant select, insert, update, delete on public.game_weeks to service_role;
grant select, insert, update, delete on public.players to service_role;
grant select, insert, update, delete on public.player_stats to service_role;
grant usage, select on all sequences in schema public to service_role;

alter table public.profiles enable row level security;
alter table public.competition_admins enable row level security;
alter table public.game_weeks enable row level security;
alter table public.players enable row level security;
alter table public.picks enable row level security;
alter table public.player_stats enable row level security;

drop policy if exists "Authenticated users can read profiles" on public.profiles;
create policy "Authenticated users can read profiles"
  on public.profiles for select to authenticated using (true);
drop policy if exists "Admins can read competition admins" on public.competition_admins;
create policy "Admins can read competition admins"
  on public.competition_admins for select to authenticated using (public.is_competition_admin());

drop policy if exists "Authenticated users can read weeks" on public.game_weeks;
create policy "Authenticated users can read weeks"
  on public.game_weeks for select to authenticated using (true);
drop policy if exists "Admins can manage weeks" on public.game_weeks;
create policy "Admins can manage weeks"
  on public.game_weeks for all to authenticated
  using (public.is_competition_admin())
  with check (public.is_competition_admin());

drop policy if exists "Authenticated users can read players" on public.players;
create policy "Authenticated users can read players"
  on public.players for select to authenticated using (true);
drop policy if exists "Admins can manage players" on public.players;
create policy "Admins can manage players"
  on public.players for all to authenticated
  using (public.is_competition_admin())
  with check (public.is_competition_admin());

drop policy if exists "Authenticated users can read picks" on public.picks;
drop policy if exists "Users read own or revealed weekly picks" on public.picks;
create policy "Users read own or revealed weekly picks"
  on public.picks for select to authenticated
  using (
    profile_id = (select auth.uid())
    or exists (
      select 1
      from public.game_weeks
      where game_weeks.id = picks.game_week_id
        and game_weeks.first_game_at <= now()
    )
  );

drop policy if exists "Authenticated users can read player stats" on public.player_stats;
create policy "Authenticated users can read player stats"
  on public.player_stats for select to authenticated using (true);
drop policy if exists "Admins can manage player stats" on public.player_stats;
create policy "Admins can manage player stats"
  on public.player_stats for all to authenticated
  using (public.is_competition_admin())
  with check (public.is_competition_admin());
