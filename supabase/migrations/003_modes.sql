-- Shadow Radius: game modes (normal / nightmare) and stage tracking. Safe to run more than once.
-- Nightmare unlocks after clearing Stage 5 in Normal (reaching Stage 6) once. The server checks it.

alter table public.sr_runs add column if not exists mode text not null default 'normal' check (mode in ('normal', 'nightmare'));
alter table public.sr_scores add column if not exists mode text not null default 'normal' check (mode in ('normal', 'nightmare'));
alter table public.sr_scores add column if not exists stage int not null default 1;
create index if not exists sr_scores_mode_score_idx on public.sr_scores(mode, score desc);

create or replace function public.sr__nightmare_unlocked(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sr_scores where user_id = p_user and mode = 'normal' and stage >= 6)
$$;

-- sr_me: + nightmare_unlocked, best_stage, best score per mode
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
    'games', (select count(*) from public.sr_scores where user_id = u.id),
    'rank', (select 1 + count(*) from (select user_id, max(score) m from public.sr_scores where mode = 'normal' group by user_id) t
             where t.m > coalesce((select max(score) from public.sr_scores where user_id = u.id and mode = 'normal'), -1))
  ) into r from public.sr_users u where u.id = v_user;
  return r;
end $$;

-- runs now carry their mode; nightmare is refused until unlocked
drop function if exists public.sr_start_run(text);
create or replace function public.sr_start_run(p_token text, p_mode text default 'normal') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := public.sr__user_from_token(p_token); v_id uuid; v_mode text := coalesce(p_mode, 'normal');
begin
  if v_user is null then raise exception 'NOT_LOGGED_IN' using errcode = 'P0001'; end if;
  if v_mode not in ('normal', 'nightmare') then raise exception 'RUN_INVALID' using errcode = 'P0001'; end if;
  if v_mode = 'nightmare' and not public.sr__nightmare_unlocked(v_user) then raise exception 'MODE_LOCKED' using errcode = 'P0001'; end if;
  delete from public.sr_runs r where r.user_id = v_user and r.finished = false and r.started_at < now() - interval '1 day';
  insert into public.sr_runs(user_id, mode) values (v_user, v_mode) returning id into v_id;
  return v_id;
end $$;

-- submit: + stage reached; the mode comes from the run, never from the client
drop function if exists public.sr_submit_score(text, uuid, int, int, int, int);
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
     or p_exp is null or p_exp < 0 or p_exp > p_duration_s * 10 + 20
     or p_kills is null or p_kills < 0 or p_kills > p_exp
     or p_level is null or p_level < 1 or p_level > 500
     or p_stage is null or p_stage < 1 or p_stage > 1 + p_duration_s / 15 then
    raise exception 'SCORE_REJECTED' using errcode = 'P0001';
  end if;
  v_was := public.sr__nightmare_unlocked(v_user);
  v_score := p_exp * 10 + p_duration_s;
  insert into public.sr_scores(user_id, run_id, score, exp, kills, level, duration_s, mode, stage)
  values (v_user, r.id, v_score, p_exp, p_kills, p_level, p_duration_s, r.mode, p_stage);
  return json_build_object('score', v_score, 'unlocked_nightmare', not v_was and public.sr__nightmare_unlocked(v_user));
end $$;

-- leaderboard per mode
drop function if exists public.sr_leaderboard(int);
create or replace function public.sr_leaderboard(p_limit int default 20, p_mode text default 'normal')
returns table(rank bigint, username text, score int, kills int, level int, duration_s int, stage int, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select row_number() over (order by b.score desc, b.created_at asc), u.username, b.score, b.kills, b.level, b.duration_s, b.stage, b.created_at
  from (
    select distinct on (s.user_id) s.* from public.sr_scores s
    where s.mode = coalesce(p_mode, 'normal')
    order by s.user_id, s.score desc, s.created_at asc
  ) b join public.sr_users u on u.id = b.user_id
  order by b.score desc, b.created_at asc
  limit least(greatest(coalesce(p_limit, 20), 1), 100)
$$;

revoke execute on function public.sr__nightmare_unlocked(uuid) from public, anon, authenticated;
revoke execute on function public.sr_start_run(text, text), public.sr_submit_score(text, uuid, int, int, int, int, int),
  public.sr_leaderboard(int, text) from public;
grant execute on function public.sr_start_run(text, text), public.sr_submit_score(text, uuid, int, int, int, int, int),
  public.sr_leaderboard(int, text), public.sr_me(text) to anon, authenticated;
