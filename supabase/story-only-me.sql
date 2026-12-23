-- 스토리 '나만 보기'(2026-12-17). 나만 보기로 올린 스토리(data.onlyMe = true)는 쓴 사람에게만 보인다.
-- 스토리 글·사진·답글·공감 모두 다른 사람에게는 오지 않는다(답글·공감은 스토리를 볼 수 있을 때만 읽힌다).
-- 2026-12-23: 사진 저장소 파일 이름 형식이 '<글 id>.<번호>'로 바뀌어(Storage가 '~' 거부) '.'과 예전 '~' 모두에서 글 id를 찾는다.
-- Supabase 대시보드 → SQL Editor → New query 에 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하다.

drop policy if exists "posts read" on public.posts;
create policy "posts read" on public.posts for select to authenticated
  using (author = (select auth.uid()) or (not hidden and (data->>'onlyMe') is distinct from 'true' and public.can_see(author)));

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
