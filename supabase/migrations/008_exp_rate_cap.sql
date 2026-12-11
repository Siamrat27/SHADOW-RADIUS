-- The EXP-per-second check rejected real runs: a Nightmare Chapter 1 clear got ~17 EXP/s
-- (monsters x1.5, bosses x2 EXP) against a cap of 10/s, and Normal clears already reach ~9/s.
-- New caps: Normal 20 EXP/s, Nightmare 40 EXP/s (+100 slack). Everything else is unchanged.
create or replace function public.sr_submit_score(p_token text, p_run_id uuid, p_exp int, p_kills int, p_level int, p_duration_s int, p_stage int default 1)
returns json language plpgsql security definer set search_path = '' as $$
declare v_user uuid := public.sr__user_from_token(p_token); r public.sr_runs; v_score int; v_was boolean; v_was_nm boolean;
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
  if r.mode in ('bossrush', 'bossrush_nm') then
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
  insert into public.sr_scores(user_id, run_id, score, exp, kills, level, duration_s, mode, stage)
  values (v_user, r.id, v_score, p_exp, p_kills, p_level, p_duration_s, r.mode, p_stage);
  return json_build_object('score', v_score,
    'unlocked_nightmare', not v_was and public.sr__nightmare_unlocked(v_user),
    'unlocked_nmrush', not v_was_nm and public.sr__nmrush_unlocked(v_user));
end $$;
