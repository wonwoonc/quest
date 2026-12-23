-- 기록 전체 삭제(설정 → 기록 전체 삭제)를 서버까지: 내 커뮤니티 기록·공개 프로필·랭킹을 지운다(2026-12-23)
-- Supabase 대시보드 → SQL Editor → New query 에 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하다.
-- 지우는 것: 내 스토리(그 스토리의 답글·공감 포함), 내 답글, 내가 누른 공감, 팔로우(내가 한 것·받은 것), 차단 목록, 공개 프로필, 랭킹 경험치.
-- 이전 버전 보관본(user_state_versions)도 지운다: 앱이 빈 기록을 저장한 뒤 clear_my_versions()를 한 번 더 부른다
--   (빈 기록을 저장할 때 바로 전 기록이 보관본으로 하나 더 생기기 때문).
-- 남는 것: 로그인 계정, @ID, 내가 한 신고, 운영용 이벤트 기록.
-- 사진 파일은 앱이 먼저 저장소에서 지운다. 기록 본문(user_state)은 앱이 빈 기록으로 덮어쓴다.
create or replace function public.reset_my_data() returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  t text;
  stmts text[] := array[
    'public.posts|delete from public.posts where author = $1',
    'public.replies|delete from public.replies where author = $1',
    'public.post_likes|delete from public.post_likes where user_id = $1',
    'public.reply_likes|delete from public.reply_likes where user_id = $1',
    'public.follows|delete from public.follows where follower = $1 or followee = $1',
    'public.blocks|delete from public.blocks where blocker = $1',
    'public.profiles_pub|delete from public.profiles_pub where user_id = $1',
    'public.rank_daily|delete from public.rank_daily where user_id = $1',
    'public.rank_stats|delete from public.rank_stats where user_id = $1',
    'public.user_state_versions|delete from public.user_state_versions where user_id = $1'];
begin
  if uid is null then raise exception 'not signed in'; end if;
  foreach t in array stmts loop
    -- 아직 만들지 않은 표는 건너뛴다
    if to_regclass(split_part(t, '|', 1)) is not null then execute split_part(t, '|', 2) using uid; end if;
  end loop;
end $$;
revoke all on function public.reset_my_data() from public, anon;
grant execute on function public.reset_my_data() to authenticated;

-- 빈 기록을 저장한 뒤: 그때 생긴 보관본까지 지운다
create or replace function public.clear_my_versions() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if to_regclass('public.user_state_versions') is not null then delete from public.user_state_versions where user_id = auth.uid(); end if;
end $$;
revoke all on function public.clear_my_versions() from public, anon;
grant execute on function public.clear_my_versions() to authenticated;
