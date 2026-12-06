-- Shadow Radius: Boss Rush mode. Needs 003_modes.sql. Safe to run more than once.
-- Unlocks exactly like Nightmare (clear Stage 5 in Normal once). The server computes the score:
--   bosses beaten × 1000 + (all 5 beaten ? max(0, 1200 − seconds) : 0)
-- In Boss Rush, p_kills = bosses beaten and p_stage = bosses beaten + 1.

alter table public.sr_runs drop constraint if exists sr_runs_mode_check;
alter table public.sr_runs add constraint sr_runs_mode_check check (mode in ('normal', 'nightmare', 'bossrush'));
alter table public.sr_scores drop constraint if exists sr_scores_mode_check;
alter table public.sr_scores add constraint sr_scores_mode_check check (mode in ('normal', 'nightmare', 'bossrush'));

-- sr_me: + best_bossrush
create or replace function public.sr_me(p_token text) returns json
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := public.sr__user_from_token(p_token); r json;
begin
  if v_user is null then return null; end if;
  select json_build_object(
    'username', u.username,
    'is_admin', u.is_admin,
    'nightmare_unlocked', public.sr__nightmare_unlocked(u.id),
    'best_stage', coalesce((select max(stage) from public.sr_scores where user_id = u.id and mode = 'normal'), 0),
    'best_score', coalesce((select max(score) from public.sr_scores where user_id = u.id and mode = 'normal'), 0),
    'best_nightmare', coalesce((select max(score) from public.sr_scores where user_id = u.id and mode = 'nightmare'), 0),
    'best_bossrush', coalesce((select max(score) from public.sr_scores where user_id = u.id and mode = 'bossrush'), 0),
    'games', (select count(*) from public.sr_scores where user_id = u.id),
    'rank', (select 1 + count(*) from (select user_id, max(score) m from public.sr_scores where mode = 'normal' group by user_id) t
             where t.m > coalesce((select max(score) from public.sr_scores where user_id = u.id and mode = 'normal'), -1))
  ) into r from public.sr_users u where u.id = v_user;
  return r;
end $$;

-- start: Boss Rush is locked behind the same condition as Nightmare
create or replace function public.sr_start_run(p_token text, p_mode text default 'normal') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := public.sr__user_from_token(p_token); v_id uuid; v_mode text := coalesce(p_mode, 'normal');
begin
  if v_user is null then raise exception 'NOT_LOGGED_IN' using errcode = 'P0001'; end if;
  if v_mode not in ('normal', 'nightmare', 'bossrush') then raise exception 'RUN_INVALID' using errcode = 'P0001'; end if;
  if v_mode in ('nightmare', 'bossrush') and not public.sr__nightmare_unlocked(v_user) then raise exception 'MODE_LOCKED' using errcode = 'P0001'; end if;
  delete from public.sr_runs r where r.user_id = v_user and r.finished = false and r.started_at < now() - interval '1 day';
  insert into public.sr_runs(user_id, mode) values (v_user, v_mode) returning id into v_id;
  return v_id;
end $$;

-- submit: Boss Rush has its own checks and score
create or replace function public.sr_submit_score(p_token text, p_run_id uuid, p_exp int, p_kills int, p_level int, p_duration_s int, p_stage int default 1)
returns json language plpgsql security definer set search_path = '' as $$
declare v_user uuid := public.sr__user_from_token(p_token); r public.sr_runs; v_score int; v_was boolean;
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
  if r.mode = 'bossrush' then
    -- 5 bosses at most, one per stage, and no boss goes down in under 5 s
    if p_kills > 5 or p_stage <> p_kills + 1 or p_kills * 5 > p_duration_s or p_exp > 2000 then
      raise exception 'SCORE_REJECTED' using errcode = 'P0001';
    end if;
    v_score := p_kills * 1000 + case when p_kills >= 5 then greatest(0, 1200 - p_duration_s) else 0 end;
  else
    if p_exp > p_duration_s * 10 + 20 or p_kills > p_exp or p_stage > 1 + p_duration_s / 15 then
      raise exception 'SCORE_REJECTED' using errcode = 'P0001';
    end if;
    v_score := p_exp * 10 + p_duration_s;
  end if;
  v_was := public.sr__nightmare_unlocked(v_user);
  insert into public.sr_scores(user_id, run_id, score, exp, kills, level, duration_s, mode, stage)
  values (v_user, r.id, v_score, p_exp, p_kills, p_level, p_duration_s, r.mode, p_stage);
  return json_build_object('score', v_score, 'unlocked_nightmare', not v_was and public.sr__nightmare_unlocked(v_user));
end $$;

-- the leaderboard already works per mode (best score per player, highest first)
revoke execute on function public.sr_start_run(text, text), public.sr_submit_score(text, uuid, int, int, int, int, int) from public;
grant execute on function public.sr_start_run(text, text), public.sr_submit_score(text, uuid, int, int, int, int, int), public.sr_me(text) to anon, authenticated;
