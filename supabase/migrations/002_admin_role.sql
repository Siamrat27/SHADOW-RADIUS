-- Shadow Radius: developer role. Safe to run more than once.
-- The admin account itself is created by supabase/admin_seed.local.sql (not in git: it holds the password).
alter table public.sr_users add column if not exists is_admin boolean not null default false;

-- sr_me now also says whether the player is a developer (the client shows the hidden DEV menu).
create or replace function public.sr_me(p_token text) returns json
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := public.sr__user_from_token(p_token); r json;
begin
  if v_user is null then return null; end if;
  select json_build_object(
    'username', u.username,
    'is_admin', u.is_admin,
    'best_score', coalesce((select max(score) from public.sr_scores where user_id = u.id), 0),
    'games', (select count(*) from public.sr_scores where user_id = u.id),
    'rank', (select 1 + count(*) from (select user_id, max(score) m from public.sr_scores group by user_id) t
             where t.m > coalesce((select max(score) from public.sr_scores where user_id = u.id), -1))
  ) into r from public.sr_users u where u.id = v_user;
  return r;
end $$;

-- Nobody can register the name "admin" through the game.
create or replace function public.sr__reserve_admin() returns trigger
language plpgsql set search_path = '' as $$
begin
  if lower(new.username) = 'admin' and not new.is_admin then
    raise exception 'USERNAME_TAKEN' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.sr__reserve_admin() from public, anon, authenticated;
drop trigger if exists sr_users_reserve_admin on public.sr_users;
create trigger sr_users_reserve_admin before insert on public.sr_users
  for each row execute function public.sr__reserve_admin();
