-- 퀘스트 알림(웹 푸시): 시간을 정한 일일 퀘스트·미션·일정을 그 시각(미리 알림만큼 먼저)에 휴대폰으로 알린다.
-- Supabase 대시보드 → SQL Editor → New query 에 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하다.
-- 먼저 setup.sql과 fix-2026-11.sql(ts_or_null)이 실행돼 있어야 한다. 맨 아래 '1분마다 발송' 부분은 따로 실행한다.
--
-- 흐름: 앱이 기록이 바뀔 때마다 앞으로 7일의 알림 목록을 set_push_plan으로 올린다
--       → Supabase cron이 1분마다 /api/push/tick 을 부른다 → 서버가 때가 된 알림을 골라(push_take_due) 그 사람 기기로 보낸다.
-- 알림 내용(퀘스트 이름)은 푸시에 싣지 않고, 기기가 받은 뒤 /api/push/msg 에서 가져간다.

-- 1) 기기 구독: 이용자는 자기 기기 것만 넣고 지운다. 보낼 문구(pending)는 서버가 쓴다.
create table if not exists public.push_subs (
  endpoint   text primary key check (char_length(endpoint) <= 1000 and endpoint like 'https://%'),
  user_id    uuid not null references auth.users(id) on delete cascade,
  sub        jsonb not null check (pg_column_size(sub) <= 4096),
  pending    jsonb,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on public.push_subs (user_id);
alter table public.push_subs enable row level security;
drop policy if exists push_subs_own on public.push_subs;
create policy push_subs_own on public.push_subs for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.push_subs from anon, authenticated;
grant select, insert, update, delete on public.push_subs to authenticated;

-- 2) 보낼 알림 목록(앱이 set_push_plan으로만 바꾼다. 직접 읽고 쓰지 못한다)
create table if not exists public.push_due (
  user_id uuid not null references auth.users(id) on delete cascade,
  key     text not null check (char_length(key) <= 120),
  fire_at timestamptz not null,
  title   text not null check (char_length(title) <= 60),
  body    text not null check (char_length(body) <= 80),
  sent    boolean not null default false,
  primary key (user_id, key)
);
create index if not exists push_due_fire on public.push_due (fire_at) where not sent;
alter table public.push_due enable row level security;
revoke all on public.push_due from anon, authenticated;

-- 3) 내 알림 목록 바꾸기: 아직 안 보낸 것은 모두 새 목록으로, 이미 보낸 것은 다시 보내지 않는다. 최대 300개
create or replace function public.set_push_plan(rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) > 300 then raise exception 'bad plan'; end if;
  delete from public.push_due where user_id = auth.uid() and (not sent or fire_at < now() - interval '2 days');
  insert into public.push_due (user_id, key, fire_at, title, body)
  select auth.uid(), left(r->>'key', 120), public.ts_or_null(r->>'fire_at'), left(r->>'title', 60), left(coalesce(r->>'body', ''), 80)
  from jsonb_array_elements(rows) r
  where jsonb_typeof(r) = 'object' and coalesce(r->>'key', '') <> '' and coalesce(r->>'title', '') <> ''
    and public.ts_or_null(r->>'fire_at') between now() - interval '1 minute' and now() + interval '8 days'
  on conflict (user_id, key) do nothing;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.set_push_plan(jsonb) from public, anon;
grant execute on function public.set_push_plan(jsonb) to authenticated;

-- 4) 때가 된 알림 가져가기(서버 전용): 보냄으로 표시하고 돌려준다. 10분 넘게 늦은 것은 보내지 않는다
create or replace function public.push_take_due() returns table(user_id uuid, title text, body text, fire_at timestamptz)
language sql security definer set search_path = '' as $$
  update public.push_due d set sent = true
  where not d.sent and d.fire_at <= now() and d.fire_at > now() - interval '10 minutes'
    and exists (select 1 from public.push_subs s where s.user_id = d.user_id)
  returning d.user_id, d.title, d.body, d.fire_at $$;
revoke all on function public.push_take_due() from public, anon, authenticated;
grant execute on function public.push_take_due() to service_role;

-- 5) 1분마다 발송(따로 실행):
--    ① Database → Extensions 에서 pg_cron, pg_net 을 켠다.
--    ② '<PUSH_CRON_SECRET>' 를 Cloudflare 환경 변수 PUSH_CRON_SECRET 과 똑같은 값으로 바꿔 아래 4줄만 실행한다.
-- select cron.schedule('quest-push', '* * * * *', $$
--   select net.http_post(url := 'https://myquestline.pages.dev/api/push/tick',
--     headers := jsonb_build_object('Content-Type','application/json','x-cron-secret','<PUSH_CRON_SECRET>'), body := '{}'::jsonb);
-- $$);
