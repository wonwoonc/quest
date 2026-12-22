-- 프로필 이름 12자(2026-12-22). 앱 입력 칸과 같은 한도.
-- 새로 정하거나 바꾸는 이름만 12자까지 막는다. 이미 12자가 넘는 이름은 그대로 두고(운영 데이터 유지),
-- 그 사람이 소개·사진 등 다른 것만 바꿀 때는 저장이 막히지 않는다. 이름을 고칠 때만 12자 안으로.
-- 전체 상한 20자(profile-limits.sql)는 안전선으로 그대로 둔다. 여러 번 실행해도 안전하다.
create or replace function public.profiles_pub_nick_12() returns trigger
language plpgsql set search_path = '' as $$
begin
  if char_length(coalesce(new.data->>'nick', '')) > 12
     and (tg_op = 'INSERT' or (new.data->>'nick') is distinct from (old.data->>'nick')) then
    raise exception 'nick_too_long' using errcode = '23514', detail = '이름은 12자까지예요';
  end if;
  return new;
end $$;

drop trigger if exists profiles_pub_nick_12 on public.profiles_pub;
create trigger profiles_pub_nick_12 before insert or update on public.profiles_pub
  for each row execute function public.profiles_pub_nick_12();
