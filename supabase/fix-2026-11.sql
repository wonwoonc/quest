-- 주의(2026-12-21): 이 파일 뒤에 rank-weekly-activity.sql을 실행했다면, 이 파일을 다시 실행한 뒤 rank-weekly-activity.sql도 다시 실행한다.
-- 2026-11 서버 보강 세 가지: ① 사용 통계 저장  ② 랭킹·레벨 조작 막기  ③ 기록 이전 버전 보관과 되돌리기
-- Supabase 대시보드 → SQL Editor → New query 에 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하다.
-- 먼저 setup.sql · community.sql · ranking.sql · events.sql 이 실행돼 있어야 한다.
-- 운영 기록(user_state)은 읽기만 하고 바꾸지 않는다.

-- ─────────────────────────────────────────────
-- ① 사용 통계: 앱이 events 표에 직접 넣으며 '중복이면 무시'를 쓰면 읽기 권한이 없어 매번 거절됐다.
--    서버 전용 기능으로 받는다. 계정은 서버가 로그인 정보로 채우고, 같은 event_id는 건너뛴다.
-- ─────────────────────────────────────────────
create or replace function public.ts_or_null(t text) returns timestamptz
language plpgsql immutable set search_path = '' as $$
begin return t::timestamptz; exception when others then return null; end $$;

create or replace function public.date_or_null(t text) returns date
language plpgsql immutable set search_path = '' as $$
begin return t::date; exception when others then return null; end $$;

create or replace function public.log_events(rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) > 50 then raise exception 'bad batch'; end if;
  insert into public.events (event_id, event_name, user_id, anon_id, session_id, client_ts, client_tz, route, app_version, viewport_w, props)
  select (r->>'event_id')::uuid, r->>'event_name', auth.uid(), left(r->>'anon_id', 64), left(r->>'session_id', 64),
         public.ts_or_null(r->>'client_ts'), left(r->>'client_tz', 64), left(r->>'route', 40), left(r->>'app_version', 40),
         case when (r->>'viewport_w') ~ '^[0-9]{1,5}$' then (r->>'viewport_w')::integer end,
         case when jsonb_typeof(r->'props') = 'object' and pg_column_size(r->'props') <= 2048 then r->'props' else '{}'::jsonb end
  from jsonb_array_elements(rows) r
  where jsonb_typeof(r) = 'object'
    and (r->>'event_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (r->>'event_name') ~ '^[a-z_]{3,40}$'
  on conflict (event_id) do nothing;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.log_events(jsonb) from public, anon;
grant execute on function public.log_events(jsonb) to authenticated;

-- 그동안 쌓이지 못한 통계 중 되살릴 수 있는 것(읽기 전용 보기, 운영자만): 각자의 보상 원장에 남은 완료·구매 기록 + 가입일
create or replace view public.events_recovered with (security_invoker = true) as
  select u.user_id, case when e->>'type' = 'spend' then 'shop_purchase_completed'
                         when (e->>'source') like '["task"%' then 'mission_completed'
                         when (e->>'source') like '["habit"%' then 'daily_quest_completed'
                         when (e->>'source') like '["goal"%' then 'quest_achieved' end as event_name,
         to_timestamp((e->>'at')::double precision / 1000) as at, e->>'date' as kst_date
  from public.user_state u, jsonb_array_elements(case when jsonb_typeof(u.data->'economy'->'events') = 'array' then u.data->'economy'->'events' else '[]'::jsonb end) e
  where (e->>'at') ~ '^[0-9]{10,14}$' and (e->>'type' = 'spend' or (e->>'type' = 'issue' and (e->>'source') ~ '^\["(task|habit|goal)"'))
  union all
  select id, 'signup_completed', created_at, to_char(created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD') from auth.users;
revoke all on public.events_recovered from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- ② 랭킹·레벨: 기록(user_state)은 본인이 직접 쓸 수 있어서, 지난 날짜로 경험치를 적어 넣으면 전체 1위가 쉬웠다.
--    · 서버가 '그날 받은 경험치'를 그날(늦어도 다음 날) 직접 적어 두고, 그보다 지난 날짜는 나중에 바뀌어도 세지 않는다
--    · 하루 상한 400 → 300 (정상 사용자의 하루 최대는 약 270)
--    · 예전 잔액을 옮긴 기록(baseline)은 이 파일을 처음 실행할 때 한 번만 반영하고 이후에는 바뀌지 않는다
--    · 다른 사람에게 보이는 레벨(공개 프로필의 경험치)도 서버가 계산한 값으로 채운다
-- ─────────────────────────────────────────────
create table if not exists public.rank_daily (
  user_id uuid not null references auth.users(id) on delete cascade,
  day     date not null,
  xp      integer not null default 0,
  primary key (user_id, day)
);
alter table public.rank_daily enable row level security;
revoke all on public.rank_daily from anon, authenticated;
alter table public.rank_stats add column if not exists base_xp integer not null default 0;
create table if not exists public.rank_migrated (done_at timestamptz primary key default now());
alter table public.rank_migrated enable row level security;
revoke all on public.rank_migrated from anon, authenticated;

-- 기록(JSON)의 그날 경험치(상한 적용)
create or replace function public.rank_day_xp(d jsonb, dd date) returns integer
language sql immutable set search_path = '' as $$
  select greatest(0, least(coalesce(sum((e->>'xp')::numeric), 0), 300))::integer
  from jsonb_array_elements(case when jsonb_typeof(d->'economy'->'events') = 'array' then d->'economy'->'events' else '[]'::jsonb end) e
  where coalesce(e->>'type', '') <> 'baseline' and (e->>'xp') ~ '^-?[0-9]+(\.[0-9]+)?$' and e->>'date' = to_char(dd, 'YYYY-MM-DD') $$;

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

-- 공개 프로필을 저장할 때 앱이 보낸 경험치 대신 서버 값으로
create or replace function public.profiles_pub_xp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.data := jsonb_set(case when jsonb_typeof(new.data) = 'object' then new.data else '{}'::jsonb end, '{xp}',
    to_jsonb(coalesce((select s.total_xp from public.rank_stats s where s.user_id = new.user_id), 0)));
  return new;
end $$;
drop trigger if exists profiles_pub_xp on public.profiles_pub;
create trigger profiles_pub_xp before insert or update on public.profiles_pub for each row execute function public.profiles_pub_xp();

-- 처음 한 번만: 지금까지의 기록을 날짜별로 옮긴다(출시 전 기록은 그대로 믿는다). 다시 실행해도 건너뛴다.
do $$
declare today date := (now() at time zone 'Asia/Seoul')::date;
begin
  if exists (select 1 from public.rank_migrated) then return; end if;
  insert into public.rank_daily (user_id, day, xp)
    select u.user_id, public.date_or_null(x.day), greatest(0, least(x.xp, 300))::integer
    from public.user_state u,
      lateral (select e->>'date' as day, sum((e->>'xp')::numeric) as xp
               from jsonb_array_elements(case when jsonb_typeof(u.data->'economy'->'events') = 'array' then u.data->'economy'->'events' else '[]'::jsonb end) e
               where coalesce(e->>'type', '') <> 'baseline' and (e->>'xp') ~ '^-?[0-9]+(\.[0-9]+)?$' and (e->>'date') ~ '^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
               group by 1) x
    where public.date_or_null(x.day) <= today
    on conflict (user_id, day) do nothing;
  insert into public.rank_stats as s (user_id, base_xp)
    select u.user_id, greatest(0, least(coalesce((select sum((e->>'xp')::numeric) from jsonb_array_elements(case when jsonb_typeof(u.data->'economy'->'events') = 'array' then u.data->'economy'->'events' else '[]'::jsonb end) e
                                             where e->>'type' = 'baseline' and (e->>'xp') ~ '^-?[0-9]+(\.[0-9]+)?$'), 0), 50000))::integer
    from public.user_state u
    on conflict (user_id) do update set base_xp = excluded.base_xp;
  insert into public.rank_migrated default values;
  perform public.rank_calc(user_id, data) from public.user_state;
end $$;

-- ─────────────────────────────────────────────
-- ③ 이전 버전: 기록이 저장될 때마다 바로 전 기록을 따로 보관한다(사진 데이터는 빼고).
--    · 10분에 한 개까지, 최근 5개 + 최근 7일은 하루 1개(가장 늦은 것) → 계정당 최대 12개
--    · 기록이 깨져 앱이 열리지 않으면, 앱이 가장 최근의 멀쩡한 버전을 찾아 되돌린다
--    · 회원 탈퇴하면 함께 지워진다
-- ─────────────────────────────────────────────
create table if not exists public.user_state_versions (
  id       bigint generated always as identity primary key,
  user_id  uuid not null references auth.users(id) on delete cascade,
  data     jsonb not null,
  saved_at timestamptz not null,           -- 그 기록이 서버에 저장됐던 시각
  kept_at  timestamptz not null default now()
);
create index if not exists user_state_versions_user on public.user_state_versions (user_id, kept_at desc);
alter table public.user_state_versions enable row level security;
revoke all on public.user_state_versions from anon, authenticated;

create or replace function public.user_state_keep() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.data is not distinct from new.data then return new; end if;
  if coalesce(current_setting('quest.restoring', true), '') <> '1'
     and exists (select 1 from public.user_state_versions v where v.user_id = old.user_id and v.kept_at > now() - interval '10 minutes') then return new; end if;
  insert into public.user_state_versions (user_id, data, saved_at) values (old.user_id, old.data - 'media', old.updated_at);
  delete from public.user_state_versions v where v.user_id = old.user_id and v.id not in (
    select id from (select id from public.user_state_versions where user_id = old.user_id order by kept_at desc limit 5) a
    union
    select id from (select distinct on ((kept_at at time zone 'Asia/Seoul')::date) id from public.user_state_versions
                    where user_id = old.user_id and kept_at > now() - interval '7 days'
                    order by (kept_at at time zone 'Asia/Seoul')::date, kept_at desc) b);
  return new;
end $$;
drop trigger if exists user_state_keep on public.user_state;
create trigger user_state_keep after update of data on public.user_state for each row execute function public.user_state_keep();

-- 내 이전 버전 목록(최근 것부터)
create or replace function public.my_state_versions() returns table(id bigint, saved_at timestamptz, bytes integer)
language sql stable security definer set search_path = '' as $$
  select v.id, v.saved_at, pg_column_size(v.data) from public.user_state_versions v where v.user_id = auth.uid() order by v.saved_at desc, v.id desc $$;
-- 버전 하나의 기록(사진은 지금 기록의 것을 붙인다)
create or replace function public.my_state_version(vid bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select v.data || jsonb_build_object('media', coalesce(case when jsonb_typeof(u.data->'media') = 'object' then u.data->'media' end, '{}'::jsonb))
  from public.user_state_versions v left join public.user_state u on u.user_id = v.user_id
  where v.id = vid and v.user_id = auth.uid() $$;
-- 되돌리기: 지금 기록도 버전으로 남긴 뒤 바꾼다. keep_media = false면 사진 데이터는 비운다(사진이 깨졌을 때)
create or replace function public.restore_my_state(vid bigint, keep_media boolean default true) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare d jsonb; t timestamptz;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  d := public.my_state_version(vid); if d is null then raise exception 'version not found'; end if;
  if not keep_media then d := jsonb_set(d, '{media}', '{}'::jsonb); end if;
  perform set_config('quest.restoring', '1', true);
  update public.user_state set data = d where user_id = auth.uid() returning updated_at into t;
  perform set_config('quest.restoring', '', true);
  return t;
end $$;
revoke all on function public.my_state_versions() from public, anon;
revoke all on function public.my_state_version(bigint) from public, anon;
revoke all on function public.restore_my_state(bigint, boolean) from public, anon;
grant execute on function public.my_state_versions() to authenticated;
grant execute on function public.my_state_version(bigint) to authenticated;
grant execute on function public.restore_my_state(bigint, boolean) to authenticated;

-- 확인용(운영자): 버전이 차지하는 용량
-- select count(*), pg_size_pretty(sum(pg_column_size(data))) from public.user_state_versions;
