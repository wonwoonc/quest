-- 프로필 이름 10자(2026-12-26). 앱 입력 칸과 같은 한도. nick-12.sql 을 대신한다.
-- 새로 정하거나 바꾸는 이름만 10자까지 막는다. 이미 10자가 넘는 이름은 그대로 두고(운영 데이터 유지),
-- 그 사람이 소개·사진 등 다른 것만 바꿀 때는 저장이 막히지 않는다. 이름을 고칠 때만 10자 안으로.
-- 전체 상한 20자(profile-limits.sql)는 안전선으로 그대로 둔다. 여러 번 실행해도 안전하다.
create or replace function public.profiles_pub_nick_10() returns trigger
language plpgsql set search_path = '' as $$
begin
  if char_length(coalesce(new.data->>'nick', '')) > 10
     and (tg_op = 'INSERT' or (new.data->>'nick') is distinct from (old.data->>'nick')) then
    raise exception 'nick_too_long' using errcode = '23514', detail = '이름은 10자까지예요';
  end if;
  return new;
end $$;

drop trigger if exists profiles_pub_nick_12 on public.profiles_pub;
drop trigger if exists profiles_pub_nick_10 on public.profiles_pub;
create trigger profiles_pub_nick_10 before insert or update on public.profiles_pub
  for each row execute function public.profiles_pub_nick_10();
