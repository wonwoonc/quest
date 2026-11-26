-- 퀘스트 랭킹: 주간 · 월간 경험치 · 전체(누적 레벨) 상위 100명, 공개한 달성 퀘스트
-- Supabase 대시보드 → SQL Editor → New query 에 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하다.
-- 먼저 setup.sql(user_state)과 community.sql(profiles_pub)이 실행돼 있어야 한다.
-- 주의: fix-2026-11.sql을 실행한 뒤에 이 파일을 다시 실행하면 rank_calc가 옛 방식(하루 400, 지난 날짜도 다시 셈)으로 돌아간다.
--       그랬다면 fix-2026-11.sql을 바로 다시 실행한다(여러 번 실행해도 안전하다).
--
-- 경험치는 기기에서 계산해 기록(user_state)에 저장되므로, 서버가 저장될 때마다 다시 계산해 랭킹 표에 옮긴다.
--  · 앱에는 하루 XP 상한이 없다(정책 3: 종류별 하루 개수 한도). 서버는 조작 방지용으로만 하루 400을 넘는 기록을 세지 않는다
--    (정상 사용자의 하루 최대는 약 270: 일일 10개·미션 15개·메인 1개·스테이지 2개를 모두 가장 어렵게 했을 때)
--  · 오늘보다 뒤 날짜의 기록은 세지 않는다
--  · 예전 잔액을 옮긴 기록(baseline)은 한 번, 최대 50,000까지만
--  · 비공개 계정은 랭킹에 나오지 않는다

-- 1) 랭킹 표(앱이 직접 읽고 쓰지 않는다: 아래 함수로만)
create table if not exists public.rank_stats (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  total_xp   integer not null default 0,
  days       jsonb   not null default '{}'::jsonb,   -- 최근 40일 하루 경험치(상한 적용, 월간 랭킹용)
  done_main  integer not null default 0,             -- 달성한 메인 퀘스트 수
  pub_done   jsonb   not null default '[]'::jsonb,   -- 공개한 달성 메인 퀘스트(최근 20개): [{t, at}]
  updated_at timestamptz not null default now()
);
alter table public.rank_stats enable row level security;
revoke all on public.rank_stats from anon, authenticated;

-- 2) 기록(JSON)에서 랭킹 값 계산
create or replace function public.rank_calc(uid uuid, d jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  cap constant integer := 400;  -- 조작 방지용 안전선(게임 규칙의 상한이 아님)
  base_cap constant integer := 50000;
  today date := (now() at time zone 'Asia/Seoul')::date;
  ev jsonb := case when jsonb_typeof(d->'economy'->'events') = 'array' then d->'economy'->'events' else '[]'::jsonb end;
  pj jsonb := case when jsonb_typeof(d->'projects') = 'object' then d->'projects' else '{}'::jsonb end;
  tot bigint := 0; recent jsonb := '{}'::jsonb; r record; dd date; v integer; dm integer; pub jsonb;
begin
  select least(coalesce(sum((e->>'xp')::numeric), 0), base_cap)::bigint into tot  -- least()는 NULL을 무시하므로 먼저 0으로 바꾼다(없으면 50,000이 붙던 문제)
    from jsonb_array_elements(ev) e where e->>'type' = 'baseline' and (e->>'xp') ~ '^-?[0-9]+(\.[0-9]+)?$';
  tot := greatest(tot, 0);
  for r in select e->>'date' as day, sum((e->>'xp')::numeric) as xp from jsonb_array_elements(ev) e
      where coalesce(e->>'type', '') <> 'baseline' and (e->>'xp') ~ '^-?[0-9]+(\.[0-9]+)?$' and (e->>'date') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      group by 1 loop
    begin dd := r.day::date; exception when others then continue; end;
    if dd > today then continue; end if;
    v := greatest(0, least(r.xp, cap))::integer;
    tot := tot + v;
    if dd >= today - 40 and v > 0 then recent := recent || jsonb_build_object(r.day, v); end if;
  end loop;
  select count(*) into dm from jsonb_each(pj) x(k, p)
    where jsonb_typeof(p) = 'object' and p->>'status' = 'done' and coalesce(p->>'parentId', '') = '';
  select coalesce(jsonb_agg(jsonb_build_object('t', left(coalesce(p->>'title', ''), 80), 'at', p->'doneAt') order by (p->>'doneAt') desc), '[]'::jsonb) into pub
    from (select p from jsonb_each(pj) x(k, p)
      where jsonb_typeof(p) = 'object' and p->>'status' = 'done' and coalesce(p->>'parentId', '') = '' and p->>'pub' = 'true'
      order by (p->>'doneAt') desc limit 20) q;
  insert into public.rank_stats as s (user_id, total_xp, days, done_main, pub_done, updated_at)
    values (uid, least(tot, 2000000000)::integer, recent, dm, pub, now())
    on conflict (user_id) do update set total_xp = excluded.total_xp, days = excluded.days, done_main = excluded.done_main, pub_done = excluded.pub_done, updated_at = now();
end $$;
revoke all on function public.rank_calc(uuid, jsonb) from public, anon, authenticated;

-- 3) 기록이 저장될 때마다 다시 계산
create or replace function public.rank_stats_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform public.rank_calc(new.user_id, new.data); return new; end $$;
drop trigger if exists rank_stats_sync on public.user_state;
create trigger rank_stats_sync after insert or update of data on public.user_state
for each row execute function public.rank_stats_sync();

-- 4) 이미 있는 기록 채우기(저장 시각은 건드리지 않는다)
select public.rank_calc(user_id, data) from public.user_state;

-- 5) 이번 주(한국 시간 월요일부터) 경험치
create or replace function public.rank_week_xp(days jsonb) returns integer
language sql stable set search_path = '' as $$
  select coalesce(sum(v::integer), 0)::integer from jsonb_each_text(days) x(k, v)
  where k >= to_char(date_trunc('week', now() at time zone 'Asia/Seoul'), 'YYYY-MM-DD') $$;

-- 5-1) 이번 달(한국 시간 1일부터) 경험치
create or replace function public.rank_month_xp(days jsonb) returns integer
language sql stable set search_path = '' as $$
  select coalesce(sum(v::integer), 0)::integer from jsonb_each_text(days) x(k, v)
  where k >= to_char(date_trunc('month', now() at time zone 'Asia/Seoul'), 'YYYY-MM-DD') $$;

-- 5-2) 종류별 점수: week | month | all
create or replace function public.rank_score(kind text, days jsonb, total integer) returns integer
language sql stable set search_path = '' as $$
  select case when kind = 'week' then public.rank_week_xp(days) when kind = 'month' then public.rank_month_xp(days) else total end $$;

-- 6) 상위 100명: kind = 'week' | 'month' | 'all'
create or replace function public.rank_list(kind text) returns table(user_id uuid, score integer, total_xp integer, done_main integer, profile jsonb)
language sql stable security definer set search_path = '' as $$
  select s.user_id, public.rank_score(kind, s.days, s.total_xp) as score, s.total_xp, s.done_main, p.data
  from public.rank_stats s join public.profiles_pub p on p.user_id = s.user_id and not p.private
  where public.rank_score(kind, s.days, s.total_xp) > 0
  order by 2 desc, s.total_xp desc, s.user_id limit 100 $$;

-- 7) 내 순위
create or replace function public.rank_me(kind text) returns table(rank integer, score integer, total_xp integer, done_main integer, hidden boolean)
language sql stable security definer set search_path = '' as $$
  with me as (select s.*, public.rank_score(kind, s.days, s.total_xp) as sc from public.rank_stats s where s.user_id = auth.uid())
  select (1 + (select count(*) from public.rank_stats o join public.profiles_pub p on p.user_id = o.user_id and not p.private
            where public.rank_score(kind, o.days, o.total_xp) > me.sc))::integer,
         me.sc, me.total_xp, me.done_main, coalesce((select p.private from public.profiles_pub p where p.user_id = me.user_id), false)
  from me $$;

-- 8) 공개한 달성 퀘스트(비공개 계정은 본인만)
create or replace function public.rank_pub_done(uid uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.pub_done from public.rank_stats s left join public.profiles_pub p on p.user_id = s.user_id
    where s.user_id = uid and (uid = auth.uid() or not coalesce(p.private, false))), '[]'::jsonb) $$;

-- 9) 프로필 순위(주간·전체): 100위 안일 때만 숫자, 아니면 null. 비공개 계정은 본인 것도 null(랭킹에 안 나오므로)
create or replace function public.rank_of(uid uuid) returns table(week_rank integer, all_rank integer)
language sql stable security definer set search_path = '' as $$
  with pool as materialized (
    select o.user_id, public.rank_week_xp(o.days) as w, o.total_xp as a
    from public.rank_stats o join public.profiles_pub p on p.user_id = o.user_id and not p.private),
  me as (select w, a from pool where user_id = uid)
  select case when me.w > 0 then nullif(least(101, 1 + (select count(*) from pool where pool.w > me.w))::integer, 101) end,
         case when me.a > 0 then nullif(least(101, 1 + (select count(*) from pool where pool.a > me.a))::integer, 101) end
  from me $$;

revoke all on function public.rank_list(text) from public, anon;
revoke all on function public.rank_me(text) from public, anon;
revoke all on function public.rank_pub_done(uuid) from public, anon;
revoke all on function public.rank_of(uuid) from public, anon;
grant execute on function public.rank_list(text) to authenticated;
grant execute on function public.rank_me(text) to authenticated;
grant execute on function public.rank_pub_done(uuid) to authenticated;
grant execute on function public.rank_of(uuid) to authenticated;
