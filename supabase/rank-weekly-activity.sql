-- 랭킹 기준 바꾸기(2026-12-21)
--  · 주간 랭킹: 미션 · 일일 퀘스트 · 저널 · 학습 자료로 받은 경험치만 센다(메인 퀘스트·스테이지 완료, 시작 가이드 등은 뺀다). 하루 300까지.
--  · 전체 랭킹: 모든 경험치를 센다. 기간 비례 완료 보상(정책 4, 1년짜리 메인 3,120)이 들어가도록 하루 상한을 300 → 4,000으로 올린다.
-- 바뀌는 것: rank_daily에 wxp 열 추가, rank_day_xp(상한), rank_day_wxp(새로), rank_calc(주간 값은 wxp로).
-- 여러 번 실행해도 안전하다. 주의: 이 파일 뒤에 fix-2026-11.sql 또는 achieve-area.sql을 다시 실행하면 rank_calc가 옛 방식으로 돌아간다(그러면 이 파일을 다시 실행).

-- 1) 하루 주간용 경험치 칸
alter table public.rank_daily add column if not exists wxp integer not null default 0;

-- 2) 그날 전체 경험치(조작 방지 안전선 하루 4,000)
create or replace function public.rank_day_xp(d jsonb, dd date) returns integer
language sql immutable set search_path = '' as $$
  select greatest(0, least(coalesce(sum((e->>'xp')::numeric), 0), 4000))::integer
  from jsonb_array_elements(case when jsonb_typeof(d->'economy'->'events') = 'array' then d->'economy'->'events' else '[]'::jsonb end) e
  where coalesce(e->>'type', '') <> 'baseline' and (e->>'xp') ~ '^-?[0-9]+(\.[0-9]+)?$' and e->>'date' = to_char(dd, 'YYYY-MM-DD') $$;

-- 3) 그날 주간 랭킹용 경험치: 미션(task) · 일일 퀘스트(habit) · 저널(journal) · 학습 자료(note, study)만, 하루 300까지
create or replace function public.rank_day_wxp(d jsonb, dd date) returns integer
language sql immutable set search_path = '' as $$
  select greatest(0, least(coalesce(sum((e->>'xp')::numeric), 0), 300))::integer
  from jsonb_array_elements(case when jsonb_typeof(d->'economy'->'events') = 'array' then d->'economy'->'events' else '[]'::jsonb end) e
  where coalesce(e->>'type', '') <> 'baseline' and (e->>'xp') ~ '^-?[0-9]+(\.[0-9]+)?$' and e->>'date' = to_char(dd, 'YYYY-MM-DD')
    and coalesce(e->>'source', '') ~ '^\["(task|habit|journal|note|study)"' $$;

-- 4) 랭킹 값 계산: 전체는 xp 합, 주간(최근 40일 days)은 wxp
create or replace function public.rank_calc(uid uuid, d jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  pj jsonb := case when jsonb_typeof(d->'projects') = 'object' then d->'projects' else '{}'::jsonb end;
  dd date; tot bigint; recent jsonb; dm integer; pub jsonb;
begin
  -- 오늘과 어제만 다시 센다(어제: 늦게 저장된 기록·자정 넘김)
  foreach dd in array array[today - 1, today] loop
    insert into public.rank_daily as r (user_id, day, xp, wxp) values (uid, dd, public.rank_day_xp(d, dd), public.rank_day_wxp(d, dd))
      on conflict (user_id, day) do update set xp = excluded.xp, wxp = excluded.wxp;
  end loop;
  select coalesce(sum(xp), 0), coalesce(jsonb_object_agg(to_char(day, 'YYYY-MM-DD'), wxp) filter (where day >= today - 40 and wxp > 0), '{}'::jsonb)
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

-- 5) 최근 40일의 주간용 경험치를 지금 기록으로 채우고(전체 경험치 xp는 지난 날짜를 건드리지 않는다), 모두 다시 계산
do $$
declare today date := (now() at time zone 'Asia/Seoul')::date;
begin
  insert into public.rank_daily as r (user_id, day, xp, wxp)
    select u.user_id, g.dd::date, 0, public.rank_day_wxp(u.data, g.dd::date)
    from public.user_state u, generate_series(today - 40, today, interval '1 day') g(dd)
    on conflict (user_id, day) do update set wxp = excluded.wxp;
  perform public.rank_calc(user_id, data) from public.user_state;
end $$;
