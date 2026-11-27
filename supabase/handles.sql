-- 퀘스트 ID(사용자 이름): 겹치지 않는 ID, 14일에 한 번 바꾸기, 프로필에 표시, ID로 로그인(/api/auth/id-login).
-- Supabase 대시보드 → SQL Editor → New query 에 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하다.
-- 먼저 setup.sql · community.sql 이 실행돼 있어야 한다. 규칙은 src/handle.js 와 같다.

create table if not exists public.handles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  handle     text not null unique,
  changed_at timestamptz not null default now()
);
alter table public.handles enable row level security;
revoke all on public.handles from anon, authenticated;

-- 규칙 검사: '' = 통과, 아니면 이유
create or replace function public.handle_problem(h text) returns text
language sql immutable set search_path = '' as $$
  select case
    when h is null or h = '' then 'empty'
    when h !~ '^[a-z0-9._]+$' then 'chars'
    when char_length(h) < 3 or char_length(h) > 20 then 'length'
    when h like '.%' or h like '%.' then 'dot_edge'
    when h like '%..%' then 'dot_double'
    when h ~ '^[0-9._]+$' then 'no_letter'
    when replace(replace(h, '.', ''), '_', '') = any (array['admin','administrator','root','system','support','help','official','quest','questline','staff','operator','manager','moderator','mod','master','gm','anthropic','claude','null','undefined','me','settings','login','signup','api','www'])
      or h = any (array['admin','administrator','root','system','support','help','official','quest','questline','staff','operator','manager','moderator','mod','master','gm','anthropic','claude','null','undefined','me','settings','login','signup','api','www']) then 'reserved'
    else '' end $$;

-- 쓸 수 있는지: ok | mine | taken | 규칙 위반 이유(로그인 전 가입 화면에서도 쓴다)
create or replace function public.handle_check(h text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v text := lower(trim(both from coalesce(h, ''))); p text; o uuid;
begin
  v := regexp_replace(v, '^@+', '');
  p := public.handle_problem(v); if p <> '' then return p; end if;
  select user_id into o from public.handles where handle = v;
  if o is null then return 'ok'; end if;
  return case when o = auth.uid() then 'mine' else 'taken' end;
end $$;

-- 내 ID와 다음에 바꿀 수 있는 때
create or replace function public.my_handle() returns table(handle text, next_change timestamptz)
language sql stable security definer set search_path = '' as $$
  select h.handle, h.changed_at + interval '14 days' from public.handles h where h.user_id = auth.uid() $$;

-- 추천 ID: 이메일 앞부분을 규칙에 맞게 다듬고, 겹치면 숫자를 붙인다
create or replace function public.suggest_handle() returns text
language plpgsql stable security definer set search_path = '' as $$
declare base text; c text; i integer := 0;
begin
  if auth.uid() is null then return null; end if;
  select lower(split_part(email, '@', 1)) into base from auth.users where id = auth.uid();
  base := regexp_replace(coalesce(base, ''), '[^a-z0-9._]', '', 'g');
  base := regexp_replace(base, '\.{2,}', '.', 'g'); base := trim(both '.' from base);
  if base !~ '[a-z]' then base := 'quest' || base; end if;
  base := left(base, 16); if char_length(base) < 3 then base := base || 'user'; end if;
  c := base;
  while public.handle_check(c) not in ('ok', 'mine') and i < 50 loop
    i := i + 1; c := left(base, 16) || (floor(random() * 9000) + 1000)::int::text;
  end loop;
  return c;
end $$;

-- ID 정하기·바꾸기: 처음에는 바로, 그다음에는 14일에 한 번. 공개 프로필에도 반영한다
create or replace function public.set_handle(h text) returns text
language plpgsql security definer set search_path = '' as $$
declare v text := regexp_replace(lower(trim(both from coalesce(h, ''))), '^@+', ''); p text; cur record;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  p := public.handle_check(v);
  if p = 'mine' then return 'same'; end if;
  if p <> 'ok' then return p; end if;
  select * into cur from public.handles where user_id = auth.uid();
  if found and cur.changed_at > now() - interval '14 days' then return 'too_soon'; end if;
  begin
    insert into public.handles (user_id, handle, changed_at) values (auth.uid(), v, now())
      on conflict (user_id) do update set handle = excluded.handle, changed_at = now();
  exception when unique_violation then return 'taken';
  end;
  update public.profiles_pub set data = data where user_id = auth.uid();  -- 아래 트리거가 ID를 채운다
  return 'saved';
end $$;

-- 공개 프로필의 ID는 서버 값으로만(앱이 보낸 값은 무시)
create or replace function public.profiles_pub_handle() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v text := (select handle from public.handles where user_id = new.user_id);
begin
  new.data := case when jsonb_typeof(new.data) = 'object' then new.data else '{}'::jsonb end - 'handle';
  if v is not null then new.data := new.data || jsonb_build_object('handle', v); end if;
  return new;
end $$;
drop trigger if exists profiles_pub_handle on public.profiles_pub;
create trigger profiles_pub_handle before insert or update on public.profiles_pub for each row execute function public.profiles_pub_handle();

-- ID로 로그인할 때 서버(/api/auth/id-login)만 쓴다: ID → 계정. 앱(anon·authenticated)은 부를 수 없다(이메일이 새지 않게)
create or replace function public.user_for_handle(h text) returns uuid
language sql stable security definer set search_path = '' as $$
  select user_id from public.handles where handle = regexp_replace(lower(trim(both from coalesce(h, ''))), '^@+', '') $$;

revoke all on function public.handle_problem(text) from public;
revoke all on function public.handle_check(text) from public;
revoke all on function public.my_handle() from public, anon;
revoke all on function public.suggest_handle() from public, anon;
revoke all on function public.set_handle(text) from public, anon;
revoke all on function public.user_for_handle(text) from public, anon, authenticated;
grant execute on function public.handle_problem(text) to anon, authenticated;
grant execute on function public.handle_check(text) to anon, authenticated;
grant execute on function public.my_handle() to authenticated;
grant execute on function public.suggest_handle() to authenticated;
grant execute on function public.set_handle(text) to authenticated;
grant execute on function public.user_for_handle(text) to service_role;
