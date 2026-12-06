-- Shadow Radius game: isolated custom auth + leaderboard (prefix sr_)
-- Does not touch any existing table. Run once in Supabase SQL Editor.
create table public.sr_users (
  id uuid primary key default gen_random_uuid(),
  username text not null check (username ~ '^[A-Za-z0-9_]{3,16}$'),
  pass_hash text not null,
  failed_count int not null default 0,
  locked_until timestamptz,
  created_ip text,
  created_at timestamptz not null default now()
);
create unique index sr_users_username_lower_idx on public.sr_users (lower(username));

create table public.sr_sessions (
  token_hash text primary key,
  user_id uuid not null references public.sr_users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index sr_sessions_user_idx on public.sr_sessions(user_id);

create table public.sr_captchas (
  id uuid primary key default gen_random_uuid(),
  answer int not null,
  expires_at timestamptz not null
);

create table public.sr_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.sr_users(id) on delete cascade,
  started_at timestamptz not null default now(),
  finished boolean not null default false
);
create index sr_runs_user_idx on public.sr_runs(user_id);

create table public.sr_scores (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.sr_users(id) on delete cascade,
  run_id uuid not null unique references public.sr_runs(id) on delete cascade,
  score int not null,
  exp int not null,
  kills int not null,
  level int not null,
  duration_s int not null,
  created_at timestamptz not null default now()
);
create index sr_scores_user_score_idx on public.sr_scores(user_id, score desc);
create index sr_scores_score_idx on public.sr_scores(score desc);

alter table public.sr_users enable row level security;
alter table public.sr_sessions enable row level security;
alter table public.sr_captchas enable row level security;
alter table public.sr_runs enable row level security;
alter table public.sr_scores enable row level security;
revoke all on public.sr_users, public.sr_sessions, public.sr_captchas, public.sr_runs, public.sr_scores from anon, authenticated;

create or replace function public.sr__hash(p text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(p, 'sha256'), 'hex')
$$;

create or replace function public.sr__user_from_token(p_token text) returns uuid
language sql stable security definer set search_path = '' as $$
  select s.user_id from public.sr_sessions s
  where s.token_hash = public.sr__hash(coalesce(p_token, '')) and s.expires_at > now()
$$;

create or replace function public.sr__client_ip() returns text
language sql stable set search_path = '' as $$
  select split_part(coalesce(nullif(current_setting('request.headers', true), '')::json->>'x-forwarded-for', 'unknown'), ',', 1)
$$;

create or replace function public.sr__new_session(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  delete from public.sr_sessions where expires_at < now();
  insert into public.sr_sessions(token_hash, user_id, expires_at)
  values (public.sr__hash(v_token), p_user, now() + interval '30 days');
  return v_token;
end $$;

create or replace function public.sr_captcha_new() returns json
language plpgsql security definer set search_path = '' as $$
declare a int; b int; op int; ans int; q text; v_id uuid;
begin
  delete from public.sr_captchas where expires_at < now();
  a := 2 + floor(random() * 10)::int;
  b := 2 + floor(random() * 10)::int;
  op := floor(random() * 3)::int;
  if op = 0 then ans := a + b; q := a || ' + ' || b;
  elsif op = 1 then
    if b > a then ans := a; a := b; b := ans; end if;
    ans := a - b; q := a || ' - ' || b;
  else ans := a * b; q := a || ' × ' || b;
  end if;
  insert into public.sr_captchas(answer, expires_at) values (ans, now() + interval '5 minutes') returning id into v_id;
  return json_build_object('id', v_id, 'question', q || ' = ?');
end $$;

create or replace function public.sr_register(p_username text, p_password text, p_captcha_id uuid, p_captcha_answer int)
returns json language plpgsql security definer set search_path = '' as $$
declare v_ok boolean; v_ip text := public.sr__client_ip(); v_id uuid;
begin
  delete from public.sr_captchas where id = p_captcha_id and expires_at > now() and answer = p_captcha_answer
  returning true into v_ok;
  if v_ok is null then
    delete from public.sr_captchas where id = p_captcha_id;
    raise exception 'CAPTCHA_WRONG' using errcode = 'P0001';
  end if;
  if p_username is null or p_username !~ '^[A-Za-z0-9_]{3,16}$' then
    raise exception 'USERNAME_INVALID' using errcode = 'P0001';
  end if;
  if p_password is null or length(p_password) < 6 or length(p_password) > 72 then
    raise exception 'PASSWORD_INVALID' using errcode = 'P0001';
  end if;
  if (select count(*) from public.sr_users where created_ip = v_ip and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'RATE_LIMIT' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.sr_users where lower(username) = lower(p_username)) then
    raise exception 'USERNAME_TAKEN' using errcode = 'P0001';
  end if;
  insert into public.sr_users(username, pass_hash, created_ip)
  values (p_username, extensions.crypt(p_password, extensions.gen_salt('bf', 8)), v_ip)
  returning id into v_id;
  return json_build_object('token', public.sr__new_session(v_id), 'username', p_username);
exception when unique_violation then
  raise exception 'USERNAME_TAKEN' using errcode = 'P0001';
end $$;

create or replace function public.sr_login(p_username text, p_password text)
returns json language plpgsql security definer set search_path = '' as $$
declare u public.sr_users;
begin
  select * into u from public.sr_users where lower(username) = lower(coalesce(p_username, ''));
  if u.id is null then
    raise exception 'LOGIN_FAILED' using errcode = 'P0001';
  end if;
  if u.locked_until is not null and u.locked_until > now() then
    raise exception 'LOCKED' using errcode = 'P0001';
  end if;
  if u.pass_hash <> extensions.crypt(coalesce(p_password, ''), u.pass_hash) then
    update public.sr_users set
      failed_count = case when failed_count + 1 >= 5 then 0 else failed_count + 1 end,
      locked_until = case when failed_count + 1 >= 5 then now() + interval '1 minute' else locked_until end
    where id = u.id;
    raise exception 'LOGIN_FAILED' using errcode = 'P0001';
  end if;
  update public.sr_users set failed_count = 0, locked_until = null where id = u.id;
  return json_build_object('token', public.sr__new_session(u.id), 'username', u.username);
end $$;

create or replace function public.sr_logout(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.sr_sessions where token_hash = public.sr__hash(coalesce(p_token, ''))
$$;

create or replace function public.sr_me(p_token text) returns json
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := public.sr__user_from_token(p_token); r json;
begin
  if v_user is null then return null; end if;
  select json_build_object(
    'username', u.username,
    'best_score', coalesce((select max(score) from public.sr_scores where user_id = u.id), 0),
    'games', (select count(*) from public.sr_scores where user_id = u.id),
    'rank', (select 1 + count(*) from (select user_id, max(score) m from public.sr_scores group by user_id) t
             where t.m > coalesce((select max(score) from public.sr_scores where user_id = u.id), -1))
  ) into r from public.sr_users u where u.id = v_user;
  return r;
end $$;

create or replace function public.sr_start_run(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := public.sr__user_from_token(p_token); v_id uuid;
begin
  if v_user is null then raise exception 'NOT_LOGGED_IN' using errcode = 'P0001'; end if;
  delete from public.sr_runs r where r.user_id = v_user and r.finished = false and r.started_at < now() - interval '1 day';
  insert into public.sr_runs(user_id) values (v_user) returning id into v_id;
  return v_id;
end $$;

create or replace function public.sr_submit_score(p_token text, p_run_id uuid, p_exp int, p_kills int, p_level int, p_duration_s int)
returns json language plpgsql security definer set search_path = '' as $$
declare v_user uuid := public.sr__user_from_token(p_token); r public.sr_runs; v_score int;
begin
  if v_user is null then raise exception 'NOT_LOGGED_IN' using errcode = 'P0001'; end if;
  select * into r from public.sr_runs where id = p_run_id and user_id = v_user for update;
  if r.id is null or r.finished then raise exception 'RUN_INVALID' using errcode = 'P0001'; end if;
  update public.sr_runs set finished = true where id = r.id;
  if p_duration_s is null or p_duration_s < 0
     or p_duration_s > extract(epoch from (now() - r.started_at)) + 10
     or p_exp is null or p_exp < 0 or p_exp > p_duration_s * 10 + 20
     or p_kills is null or p_kills < 0 or p_kills > p_exp
     or p_level is null or p_level < 1 or p_level > 500 then
    raise exception 'SCORE_REJECTED' using errcode = 'P0001';
  end if;
  v_score := p_exp * 10 + p_duration_s;
  insert into public.sr_scores(user_id, run_id, score, exp, kills, level, duration_s)
  values (v_user, r.id, v_score, p_exp, p_kills, p_level, p_duration_s);
  return json_build_object('score', v_score);
end $$;

create or replace function public.sr_leaderboard(p_limit int default 20)
returns table(rank bigint, username text, score int, kills int, level int, duration_s int, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select row_number() over (order by b.score desc, b.created_at asc), u.username, b.score, b.kills, b.level, b.duration_s, b.created_at
  from (
    select distinct on (s.user_id) s.* from public.sr_scores s
    order by s.user_id, s.score desc, s.created_at asc
  ) b join public.sr_users u on u.id = b.user_id
  order by b.score desc, b.created_at asc
  limit least(greatest(coalesce(p_limit, 20), 1), 100)
$$;

revoke execute on function public.sr__hash(text), public.sr__user_from_token(text), public.sr__client_ip(), public.sr__new_session(uuid) from public, anon, authenticated;
revoke execute on function public.sr_captcha_new(), public.sr_register(text, text, uuid, int), public.sr_login(text, text),
  public.sr_logout(text), public.sr_me(text), public.sr_start_run(text),
  public.sr_submit_score(text, uuid, int, int, int, int), public.sr_leaderboard(int) from public;
grant execute on function public.sr_captcha_new(), public.sr_register(text, text, uuid, int), public.sr_login(text, text),
  public.sr_logout(text), public.sr_me(text), public.sr_start_run(text),
  public.sr_submit_score(text, uuid, int, int, int, int), public.sr_leaderboard(int) to anon, authenticated;
