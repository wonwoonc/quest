-- X-10 이벤트 로깅 + 매일 정합성 점검
-- Supabase 대시보드 → SQL Editor → New query 에 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하다.
-- 먼저 setup.sql(user_state)과 ranking.sql(rank_stats)이 실행돼 있어야 한다.
--
-- · 앱은 핵심 행동마다 events에 한 줄을 넣는다(본인 줄만, 읽기는 운영자만).
-- · 날짜는 서버가 받은 시각(received_at)으로 한국 날짜(kst_date)를 계산한다.
-- · 이메일·비밀번호·글 본문은 넣지 않는다(앱이 빼고 보낸다. 서버도 props 크기를 제한한다).

-- 1) 이벤트 표
create table if not exists public.events (
  event_id    uuid primary key,
  event_name  text not null check (event_name ~ '^[a-z_]{3,40}$'),
  user_id     uuid references auth.users(id) on delete cascade,
  anon_id     text check (char_length(anon_id) <= 64),
  session_id  text check (char_length(session_id) <= 64),
  client_ts   timestamptz,
  client_tz   text check (char_length(client_tz) <= 64),
  received_at timestamptz not null default now(),
  kst_date    date generated always as ((received_at at time zone 'Asia/Seoul')::date) stored,
  route       text check (char_length(route) <= 40),
  app_version text check (char_length(app_version) <= 40),
  viewport_w  integer,
  props       jsonb not null default '{}'::jsonb check (pg_column_size(props) <= 2048)
);
create index if not exists events_name_day on public.events (event_name, kst_date);
create index if not exists events_user_time on public.events (user_id, received_at);
create index if not exists events_received_at on public.events (received_at); -- 90일 지난 행 파기용(2026-12-23)
alter table public.events enable row level security;
revoke all on public.events from anon, authenticated;
grant insert on public.events to authenticated;
drop policy if exists events_insert_own on public.events;
create policy events_insert_own on public.events for insert to authenticated with check (user_id = auth.uid());
-- 서버 수신 시각은 앱이 정하지 못하게 항상 지금으로
create or replace function public.events_stamp() returns trigger language plpgsql set search_path = '' as $$
begin new.received_at := now(); return new; end $$;
drop trigger if exists events_stamp on public.events;
create trigger events_stamp before insert on public.events for each row execute function public.events_stamp();

-- 2) 정합성 점검 결과 표(운영자만 본다)
create table if not exists public.integrity_issues (
  id        bigint generated always as identity primary key,
  run_at    timestamptz not null default now(),
  kst_date  date not null default ((now() at time zone 'Asia/Seoul')::date),
  check_name text not null,
  user_id   uuid,
  detail    jsonb not null default '{}'::jsonb
);
create index if not exists integrity_issues_run_at on public.integrity_issues (run_at); -- 90일 지난 행 파기용(2026-12-23)
alter table public.integrity_issues enable row level security;
revoke all on public.integrity_issues from anon, authenticated;

-- 3) 매일 점검: 어긋난 줄을 integrity_issues에 남기고 개수를 돌려준다. 자동으로 고치지 않는다.
create or replace function public.daily_integrity() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer := 0; c integer;
begin
  -- (1) 취소 대칭: 같은 출처의 지급(issue/restore) − 취소(reverse) 횟수는 0 또는 1이어야 하고, 취소 금액은 지급 금액의 정확한 음수
  insert into public.integrity_issues (check_name, user_id, detail)
  select 'reverse_symmetry', u.user_id, jsonb_build_object('source', x.src, 'issued', x.issued, 'reversed', x.reversed, 'net', x.net)
  from public.user_state u,
  lateral (select e->>'source' as src,
                  sum(case when e->>'type' in ('issue','restore') then (e->>'xp')::numeric else 0 end) as issued,
                  sum(case when e->>'type' = 'reverse' then (e->>'xp')::numeric else 0 end) as reversed,
                  count(*) filter (where e->>'type' in ('issue','restore')) - count(*) filter (where e->>'type' = 'reverse') as net,
                  coalesce(max((e->>'xp')::numeric) filter (where e->>'type' = 'issue'), 0) as amt
           from jsonb_array_elements(case when jsonb_typeof(u.data->'economy'->'events') = 'array' then u.data->'economy'->'events' else '[]'::jsonb end) e
           where e->>'type' in ('issue','restore','reverse') group by 1) x
  where x.net not in (0, 1) or x.issued + x.reversed <> x.net * x.amt;
  get diagnostics c = row_count; n := n + c;
  -- (2) 토스트 = 지급액: 완료 이벤트에 남긴 보인 값과 장부 값이 다른 경우
  insert into public.integrity_issues (check_name, user_id, detail)
  select 'toast_vs_grant', user_id, props from public.events
  where event_name = 'mission_completed' and kst_date = ((now() at time zone 'Asia/Seoul')::date - 1)
    and (props->>'toast_xp_shown') is not null and (props->>'toast_xp_shown')::numeric <> (props->>'xp_delta')::numeric;
  get diagnostics c = row_count; n := n + c;
  -- (3) 랭킹 누적 XP ≤ 장부 누적 XP(랭킹은 하루 600 상한이라 같거나 작아야 한다)
  insert into public.integrity_issues (check_name, user_id, detail)
  select 'ranking_exceeds_ledger', s.user_id, jsonb_build_object('rank_xp', s.total_xp, 'ledger_xp', l.xp)
  from public.rank_stats s join public.user_state u on u.user_id = s.user_id,
  lateral (select coalesce(sum((e->>'xp')::numeric), 0) as xp from jsonb_array_elements(case when jsonb_typeof(u.data->'economy'->'events') = 'array' then u.data->'economy'->'events' else '[]'::jsonb end) e) l
  where s.total_xp > l.xp;
  get diagnostics c = row_count; n := n + c;
  -- (4) 하루 마감 표시(day_closed): 점검을 돌린 날 한 줄
  insert into public.events (event_id, event_name, user_id, props) values (gen_random_uuid(), 'day_closed', null, jsonb_build_object('issues', n));
  return n;
end $$;
revoke all on function public.daily_integrity() from public, anon, authenticated;

-- 4) 매일 자동 실행(pg_cron). 2026-12-23: 주석을 풀고 90일 지난 이벤트 파기 스케줄을 추가했다.
--    같은 날 integrity_issues 도 90일 지난 행을 파기하도록 스케줄을 더했다(처리방침 3항).
--    pg_cron 확장이 꺼져 있으면 이 부분만 실패한다. Supabase 대시보드 → Database → Extensions에서 pg_cron을 켠 뒤
--    아래를 다시 실행하세요(SQL Editor에서 create extension 줄이 성공해도 된다).
--    같은 jobname으로 cron.schedule을 다시 실행하면 기존 잡의 schedule·command가 그 자리에서 갱신된다(중복 잡이 생기지 않는다).
--    시간은 UTC 기준이다: 19:00 UTC = 다음 날 04:00 KST, 19:30 UTC = 다음 날 04:30 KST.
create extension if not exists pg_cron;

-- 매일 한국 시간 04:00 정합성 점검
select cron.schedule('daily-integrity', '0 19 * * *', $$select public.daily_integrity()$$);

-- 매일 한국 시간 04:30 서비스 이용 기록(이벤트) 90일 보관 후 파기 — 처리방침 3항 문구와 맞춘다
select cron.schedule('events-retention-90d', '30 19 * * *', $$delete from public.events where received_at < now() - interval '90 days'$$);

-- 매일 한국 시간 04:30 정합성 점검 기록(integrity_issues)도 90일 보관 후 파기 — 처리방침 3항 문구와 맞춘다
select cron.schedule('integrity-issues-retention-90d', '30 19 * * *', $$delete from public.integrity_issues where run_at < now() - interval '90 days'$$);

-- 실행할 때 한 번 바로 정리해 둔다(이후로는 위 스케줄이 매일 지운다)
delete from public.events where received_at < now() - interval '90 days';
delete from public.integrity_issues where run_at < now() - interval '90 days';

-- 확인:
--   select extname from pg_extension where extname = 'pg_cron';
--   select jobname, schedule, active, command from cron.job where jobname in ('daily-integrity', 'events-retention-90d', 'integrity-issues-retention-90d');
--   select count(*) filter (where received_at < now() - interval '90 days') as older_than_90d, count(*) as total from public.events;
--   select count(*) filter (where run_at < now() - interval '90 days') as older_than_90d, count(*) as total from public.integrity_issues;
--   select public.daily_integrity();  →  select * from public.integrity_issues order by id desc limit 50;
--   select jobid, status, start_time, end_time from cron.job_run_details order by start_time desc limit 10;
