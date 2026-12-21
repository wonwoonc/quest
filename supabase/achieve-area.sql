-- 주의(2026-12-21): 이 파일 뒤에 rank-weekly-activity.sql을 실행했다면, 이 파일을 다시 실행한 뒤 rank-weekly-activity.sql도 다시 실행한다.
-- 프로필 달성 퀘스트 하이라이트(2026-12-20): 공개한 달성 퀘스트 목록(pub_done)에 영역(a)도 담는다.
-- 다른 사람 프로필에서 영역별 뱃지로 묶어 보여 주려고. 바뀌는 것은 rank_calc 함수 하나(목록에 'a' 추가)뿐이다.
-- 실행 뒤에는 각 회원의 기록이 다음에 저장될 때 영역이 채워진다(그 전에는 '기타'로 묶임).
create or replace function public.rank_calc(uid uuid, d jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  pj jsonb := case when jsonb_typeof(d->'projects') = 'object' then d->'projects' else '{}'::jsonb end;
  dd date; tot bigint; recent jsonb; dm integer; pub jsonb;
begin
  -- 오늘과 어제만 다시 센다(어제: 늦게 저장된 기록·자정 넘김)
  foreach dd in array array[today - 1, today] loop
    insert into public.rank_daily as r (user_id, day, xp) values (uid, dd, public.rank_day_xp(d, dd))
      on conflict (user_id, day) do update set xp = excluded.xp;
  end loop;
  select coalesce(sum(xp), 0), coalesce(jsonb_object_agg(to_char(day, 'YYYY-MM-DD'), xp) filter (where day >= today - 40 and xp > 0), '{}'::jsonb)
    into tot, recent from public.rank_daily where user_id = uid and day <= today;
  tot := tot + coalesce((select base_xp from public.rank_stats where user_id = uid), 0);
  select count(*) into dm from jsonb_each(pj) x(k, p)
    where jsonb_typeof(p) = 'object' and p->>'status' = 'done' and coalesce(p->>'parentId', '') = '';
  select coalesce(jsonb_agg(jsonb_build_object('t', left(coalesce(p->>'title', ''), 80), 'at', p->'doneAt',
      'a', case when jsonb_typeof(p->'area') = 'array' then p->'area' else '[]'::jsonb end) order by (p->>'doneAt') desc), '[]'::jsonb) into pub
    from (select p from jsonb_each(pj) x(k, p)
      where jsonb_typeof(p) = 'object' and p->>'status' = 'done' and coalesce(p->>'parentId', '') = '' and p->>'pub' = 'true'
      order by (p->>'doneAt') desc limit 20) q;
  insert into public.rank_stats as s (user_id, total_xp, days, done_main, pub_done, updated_at)
    values (uid, least(tot, 2000000000)::integer, recent, dm, pub, now())
    on conflict (user_id) do update set total_xp = excluded.total_xp, days = excluded.days, done_main = excluded.done_main, pub_done = excluded.pub_done, updated_at = now();
  -- 공개 프로필의 경험치(다른 사람에게 보이는 레벨)도 같은 값으로
  update public.profiles_pub set data = jsonb_set(data, '{xp}', to_jsonb(least(tot, 2000000000)))
    where user_id = uid and (data->>'xp') is distinct from least(tot, 2000000000)::text;
end $$;
revoke all on function public.rank_calc(uuid, jsonb) from public, anon, authenticated;
