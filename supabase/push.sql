-- 퀘스트 알림 목록: 시간을 정한 일일 퀘스트·미션·일정을 언제 알릴지(미리 알림 반영) 계정마다 쌓아 둔다.
-- Supabase 대시보드 → SQL Editor → New query 에 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하다.
-- 먼저 setup.sql과 fix-2026-11.sql(ts_or_null)이 실행돼 있어야 한다.
--
-- 지금은 목록만 쌓는다(앱 설정의 '알림'을 켠 계정만). 앱스토어 앱이 나오면
--   기기 토큰 표(FCM/APNs) + 1분마다 때가 된 줄을 골라 보내는 서버 함수를 더한다(HANDOFF.md '알림').

-- 1) 보낼 알림 목록(앱이 set_push_plan으로만 바꾼다. 직접 읽고 쓰지 못한다)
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

-- 2) 내 알림 목록 바꾸기: 아직 안 보낸 것은 모두 새 목록으로, 이미 보낸 것은 다시 보내지 않는다. 최대 300개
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
