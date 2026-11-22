-- 미래 시각으로 저장된 스토리·답글 바로잡기 + 앞으로 막기
-- (기기 시계가 틀렸거나 잘못 넣은 데이터면 '방금'으로 맨 위에 계속 남는다)
-- Supabase 대시보드 → SQL Editor 에 붙여 넣고 Run. 여러 번 실행해도 안전하다.

-- 1) 이미 미래 시각인 글은 서버에 실제로 저장된 시각(created_at)으로
update public.posts set at = (extract(epoch from created_at) * 1000)::bigint
  where at > (extract(epoch from now()) * 1000)::bigint + 300000;
update public.replies set at = (extract(epoch from created_at) * 1000)::bigint
  where at > (extract(epoch from now()) * 1000)::bigint + 300000;

-- 2) 앞으로 저장될 때 현재보다 5분 넘게 뒤면 현재 시각으로
create or replace function public.clamp_future_at() returns trigger
language plpgsql set search_path = '' as $$
declare lim bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  if new.at > lim + 300000 then new.at := lim; end if;
  return new;
end $$;
drop trigger if exists posts_clamp_at on public.posts;
create trigger posts_clamp_at before insert or update of at on public.posts
  for each row execute function public.clamp_future_at();
drop trigger if exists replies_clamp_at on public.replies;
create trigger replies_clamp_at before insert or update of at on public.replies
  for each row execute function public.clamp_future_at();
