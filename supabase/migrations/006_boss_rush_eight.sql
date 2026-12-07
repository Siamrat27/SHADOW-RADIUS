-- Shadow Radius: Boss Rush now has every boss, 8 (Mirthmaker and Aurael join after the Pyre Tyrant). Needs 004. Safe to run more than once.
-- Score: bosses beaten × 1000 + (all 8 beaten ? max(0, 1200 − seconds) : 0)

-- submit: Boss Rush allows 8 bosses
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
    -- 8 bosses at most, one per stage, and no boss goes down in under 5 s
    if p_kills > 8 or p_stage <> p_kills + 1 or p_kills * 5 > p_duration_s or p_exp > 3000 then
      raise exception 'SCORE_REJECTED' using errcode = 'P0001';
    end if;
    v_score := p_kills * 1000 + case when p_kills >= 8 then greatest(0, 1200 - p_duration_s) else 0 end;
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

revoke execute on function public.sr_submit_score(text, uuid, int, int, int, int, int) from public;
grant execute on function public.sr_submit_score(text, uuid, int, int, int, int, int) to anon, authenticated;
