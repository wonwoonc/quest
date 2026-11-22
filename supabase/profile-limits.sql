-- Q-M13 닉네임 20자 · 소개 80자 (앱과 같은 한도)
-- Supabase 대시보드 → SQL Editor → New query 에 붙여 넣고 Run. 여러 번 실행해도 안전하다.
-- 이미 저장된 프로필은 검사하지 않고(not valid), 앞으로 저장·수정하는 것만 막는다.
alter table public.profiles_pub drop constraint if exists profiles_pub_text_limits;
alter table public.profiles_pub add constraint profiles_pub_text_limits
  check (char_length(coalesce(data->>'nick', '')) <= 20 and char_length(coalesce(data->>'bio', '')) <= 80) not valid;
