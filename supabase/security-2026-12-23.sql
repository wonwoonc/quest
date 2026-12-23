-- 출시 전 보안 점검 후속 (2026-12-23)
-- ① 스토리 '나만 보기' 글·사진이 다른 계정에 보이지 않게(운영에 빠져 있던 story-only-me.sql 내용)
-- ② 스토리 사진 저장소 경로를 '~' 없는 '<글 id>.<번호>' 형식으로 바꾼 규칙(서버 열람 규칙도 같은 규칙)
-- ③ 기록(user_state) 한 줄 크기 상한 10MB(새로 저장·수정하는 기록부터 적용, 기존 기록은 검사하지 않음)
-- Supabase 대시보드 → SQL Editor → New query 에 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하다.
-- 먼저 setup.sql · community.sql · community-2.sql 이 실행돼 있어야 한다.
-- 이 파일 하나만 실행해도 ①이 함께 적용된다(story-only-me.sql을 먼저 실행했어도 안전).

-- ① 나만 보기 스토리: 작성자 본인에게만 보인다
drop policy if exists "posts read" on public.posts;
create policy "posts read" on public.posts for select to authenticated
  using (author = (select auth.uid()) or (not hidden and (data->>'onlyMe') is distinct from 'true' and public.can_see(author)));

-- ①·② 사진 열람 규칙: 나만 보기 스토리 사진은 막고, 새 파일 이름 '<글 id>.<번호>'와 예전 '~' 형식 모두 글 id를 찾는다
create or replace function public.media_visible(path text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare owner uuid; kind text;
begin
  begin owner := (storage.foldername(path))[1]::uuid; exception when others then return false; end;
  kind := (storage.foldername(path))[2];
  if owner = auth.uid() then return true; end if;
  if auth.uid() is null then return false; end if;
  if exists (select 1 from public.blocks b where (b.blocker = owner and b.blocked = auth.uid()) or (b.blocker = auth.uid() and b.blocked = owner)) then return false; end if;
  if kind = 'p' then return true; end if;
  if kind = 's' then
    return exists (select 1 from public.posts p where p.author = owner and not p.hidden and (p.data->>'onlyMe') is distinct from 'true'
      and p.id = split_part(replace(storage.filename(path), '~', '.'), '.', 1)) and public.can_see(owner);
  end if;
  return false;
end $$;
revoke all on function public.media_visible(text) from public, anon;
grant execute on function public.media_visible(text) to authenticated;

-- ③ 기록 크기 상한: 한 계정 기록 한 줄은 10MB까지(사진·글을 넣어도 넘지 않고, 저장 남용을 막는다).
--    not valid: 이미 저장된 기록은 검사하지 않고(운영 데이터 유지), 앞으로 저장·수정하는 것만 막는다.
--    적용 뒤 기존 기록 중 10MB를 넘는 줄이 있는지 보려면:
--      select user_id, pg_column_size(data) from public.user_state where pg_column_size(data) > 10485760;
alter table public.user_state drop constraint if exists user_state_data_size;
alter table public.user_state add constraint user_state_data_size
  check (pg_column_size(data) <= 10485760) not valid;
