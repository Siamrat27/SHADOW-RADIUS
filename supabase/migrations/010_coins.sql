-- Shadow Radius: coins. Needs 009. Safe to run more than once.
-- Every saved run pays score / 10 coins. Coins buy a mode outright, as the other way in besides its unlock condition:
--   nightmare 5,000 · bossrush 5,000 · bossrush_nm 10,000 · challenge 20,000

alter table public.sr_users add column if not exists coins int not null default 0;
alter table public.sr_users drop constraint if exists sr_users_coins_check;
alter table public.sr_users add constraint sr_users_coins_check check (coins >= 0);

-- modes bought with coins (one row per user and mode); only reached through the functions below
create table if not exists public.sr_unlocks (
  user_id uuid not null references public.sr_users(id) on delete cascade,
  mode text not null check (mode in ('nightmare', 'bossrush', 'bossrush_nm', 'challenge')),
  price int not null,
  created_at timestamptz not null default now(),
  primary key (user_id, mode)
);
alter table public.sr_unlocks enable row level security;
revoke all on table public.sr_unlocks from public, anon, authenticated;

create or replace function public.sr__unlock_price(p_mode text) returns int
language sql immutable set search_path = '' as $$
  select case p_mode when 'nightmare' then 5000 when 'bossrush' then 5000 when 'bossrush_nm' then 10000 when 'challenge' then 20000 end
$$;

-- a mode is open by its condition or by buying it
create or replace function public.sr__mode_open(p_user uuid, p_mode text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_mode
    when 'normal' then true
    when 'nightmare' then public.sr__nightmare_unlocked(p_user)
    when 'bossrush' then public.sr__nightmare_unlocked(p_user)
    when 'bossrush_nm' then public.sr__nmrush_unlocked(p_user)
    when 'challenge' then public.sr__challenge_unlocked(p_user)
    else false end
  or exists (select 1 from public.sr_unlocks where user_id = p_user and mode = p_mode)
$$;
revoke execute on function public.sr__mode_open(uuid, text) from public, anon, authenticated;

-- start: one check for every mode
create or replace function public.sr_start_run(p_token text, p_mode text default 'normal') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := public.sr__user_from_token(p_token); v_id uuid; v_mode text := coalesce(p_mode, 'normal');
begin
  if v_user is null then raise exception 'NOT_LOGGED_IN' using errcode = 'P0001'; end if;
  if v_mode not in ('normal', 'nightmare', 'bossrush', 'bossrush_nm', 'challenge') then raise exception 'RUN_INVALID' using errcode = 'P0001'; end if;
  if not public.sr__mode_open(v_user, v_mode) then raise exception 'MODE_LOCKED' using errcode = 'P0001'; end if;
  delete from public.sr_runs r where r.user_id = v_user and r.finished = false and r.started_at < now() - interval '1 day';
  insert into public.sr_runs(user_id, mode) values (v_user, v_mode) returning id into v_id;
  return v_id;
end $$;

-- buy: takes the coins and opens the mode; returns the coins left
create or replace function public.sr_buy_unlock(p_token text, p_mode text) returns json
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := public.sr__user_from_token(p_token); v_price int := public.sr__unlock_price(p_mode); v_coins int;
begin
  if v_user is null then raise exception 'NOT_LOGGED_IN' using errcode = 'P0001'; end if;
  if v_price is null then raise exception 'RUN_INVALID' using errcode = 'P0001'; end if;
  select coins into v_coins from public.sr_users where id = v_user for update;
  if public.sr__mode_open(v_user, p_mode) then raise exception 'ALREADY_UNLOCKED' using errcode = 'P0001'; end if;
  if v_coins < v_price then raise exception 'NOT_ENOUGH_COINS' using errcode = 'P0001'; end if;
  update public.sr_users set coins = coins - v_price where id = v_user returning coins into v_coins;
  insert into public.sr_unlocks(user_id, mode, price) values (v_user, p_mode, v_price);
  return json_build_object('coins', v_coins);
end $$;

-- submit: as in 009, plus score / 10 coins
create or replace function public.sr_submit_score(p_token text, p_run_id uuid, p_exp int, p_kills int, p_level int, p_duration_s int, p_stage int default 1)
returns json language plpgsql security definer set search_path = '' as $$
declare v_user uuid := public.sr__user_from_token(p_token); r public.sr_runs; v_score int; v_was boolean; v_was_nm boolean; v_was_ch boolean; v_earn int;
begin
  if v_user is null then raise exception 'NOT_LOGGED_IN' using errcode = 'P0001'; end if;
  select * into r from public.sr_runs where id = p_run_id and user_id = v_user for update;
  if r.id is null or r.finished then raise exception 'RUN_INVALID' using errcode = 'P0001'; end if;
  update public.sr_runs set finished = true where id = r.id;
  if p_duration_s is null or p_duration_s < 0
     or p_duration_s > extract(epoch from (now() - r.started_at)) + 10
     or p_exp is null or p_exp < 0
     or p_kills is null or p_kills < 0
     or p_level is null or p_level < 1 or p_level > 500
     or p_stage is null or p_stage < 1 then
    raise exception 'SCORE_REJECTED' using errcode = 'P0001';
  end if;
  if r.mode = 'challenge' then
    -- 4 pairs: the stage moves on once both of a pair are down, so kills is 2 per finished pair (+1 if one of the next pair fell)
    if p_kills > 8 or p_stage > 5 or p_kills < 2 * (p_stage - 1) or p_kills > 2 * (p_stage - 1) + 1
       or p_kills * 5 > p_duration_s or p_exp > 6000 then
      raise exception 'SCORE_REJECTED' using errcode = 'P0001';
    end if;
    v_score := p_kills * 1000 + case when p_kills >= 8 then greatest(0, 1500 - p_duration_s) else 0 end;
  elsif r.mode in ('bossrush', 'bossrush_nm') then
    -- 8 bosses at most, one per stage, and no boss goes down in under 5 s (Nightmare EXP is doubled)
    if p_kills > 8 or p_stage <> p_kills + 1 or p_kills * 5 > p_duration_s or p_exp > 6000 then
      raise exception 'SCORE_REJECTED' using errcode = 'P0001';
    end if;
    v_score := p_kills * 1000 + case when p_kills >= 8 then greatest(0, 1200 - p_duration_s) else 0 end;
  else
    if p_exp > p_duration_s * (case when r.mode = 'nightmare' then 40 else 20 end) + 100
       or p_kills > p_exp or p_stage > 1 + p_duration_s / 15 then
      raise exception 'SCORE_REJECTED' using errcode = 'P0001';
    end if;
    v_score := p_exp * 10 + p_duration_s;
  end if;
  v_was := public.sr__nightmare_unlocked(v_user);
  v_was_nm := public.sr__nmrush_unlocked(v_user);
  v_was_ch := public.sr__challenge_unlocked(v_user);
  insert into public.sr_scores(user_id, run_id, score, exp, kills, level, duration_s, mode, stage)
  values (v_user, r.id, v_score, p_exp, p_kills, p_level, p_duration_s, r.mode, p_stage);
  v_earn := v_score / 10;
  update public.sr_users set coins = coins + v_earn where id = v_user;
  return json_build_object('score', v_score, 'coins_earned', v_earn,
    'unlocked_nightmare', not v_was and public.sr__nightmare_unlocked(v_user),
    'unlocked_nmrush', not v_was_nm and public.sr__nmrush_unlocked(v_user),
    'unlocked_challenge', not v_was_ch and public.sr__challenge_unlocked(v_user));
end $$;

-- sr_me: + coins, and each mode's open state (condition or bought)
create or replace function public.sr_me(p_token text) returns json
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := public.sr__user_from_token(p_token); r json;
begin
  if v_user is null then return null; end if;
  select json_build_object(
    'username', u.username,
    'is_admin', u.is_admin,
    'coins', u.coins,
    'nightmare_unlocked', public.sr__nightmare_unlocked(u.id),
    'nmrush_unlocked', public.sr__nmrush_unlocked(u.id),
    'challenge_unlocked', public.sr__challenge_unlocked(u.id),
    'open', json_build_object(
      'nightmare', public.sr__mode_open(u.id, 'nightmare'),
      'bossrush', public.sr__mode_open(u.id, 'bossrush'),
      'bossrush_nm', public.sr__mode_open(u.id, 'bossrush_nm'),
      'challenge', public.sr__mode_open(u.id, 'challenge')),
    'best_stage', coalesce((select max(stage) from public.sr_scores where user_id = u.id and mode = 'normal'), 0),
    'best_stage_nightmare', coalesce((select max(stage) from public.sr_scores where user_id = u.id and mode = 'nightmare'), 0),
    'best_score', coalesce((select max(score) from public.sr_scores where user_id = u.id and mode = 'normal'), 0),
    'best_nightmare', coalesce((select max(score) from public.sr_scores where user_id = u.id and mode = 'nightmare'), 0),
    'best_bossrush', coalesce((select max(score) from public.sr_scores where user_id = u.id and mode = 'bossrush'), 0),
    'best_bossrush_nm', coalesce((select max(score) from public.sr_scores where user_id = u.id and mode = 'bossrush_nm'), 0),
    'best_challenge', coalesce((select max(score) from public.sr_scores where user_id = u.id and mode = 'challenge'), 0),
    'games', (select count(*) from public.sr_scores where user_id = u.id),
    'rank', (select 1 + count(*) from (select user_id, max(score) m from public.sr_scores where mode = 'normal' group by user_id) t
             where t.m > coalesce((select max(score) from public.sr_scores where user_id = u.id and mode = 'normal'), -1))
  ) into r from public.sr_users u where u.id = v_user;
  return r;
end $$;

revoke execute on function public.sr_start_run(text, text), public.sr_submit_score(text, uuid, int, int, int, int, int), public.sr_buy_unlock(text, text) from public;
grant execute on function public.sr_start_run(text, text), public.sr_submit_score(text, uuid, int, int, int, int, int), public.sr_buy_unlock(text, text), public.sr_me(text) to anon, authenticated;
