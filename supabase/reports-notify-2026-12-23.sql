-- 신고 알림 메일 최소화 A안 (2026-12-23, Y 선택)
-- 신고가 들어오면 운영자 메일로 보내는 내용에서 이메일 주소·계정 ID·글/답글 내용을 빼고,
-- 신고 번호 · 대상 종류 · 대상 id · 신고 사유 · 시각 · 처리 안내만 남긴다.
-- 계정 신고(target_type = 'user')는 대상 id가 계정 UUID라서 메일 본문에 넣지 않고 대상 종류 '계정'만 보낸다(스토리·답글 신고는 대상 id를 그대로 보낸다). reports 행의 target_id는 그대로 남는다.
-- Supabase 대시보드 → SQL Editor → New query 에 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하다.
-- 먼저 community.sql · community-2.sql 이 실행돼 있어야 한다(reports 표·트리거·Resend 키가 있는 상태).
-- community-2.sql 의 같은 함수도 이 내용으로 바꿔 두었으므로, 이 파일 하나만 실행해도 적용된다.

create or replace function public.reports_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text; kind text;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
  if k is null then return new; end if;
  kind := case new.target_type when 'post' then '스토리' when 'reply' then '답글' when 'user' then '계정' else new.target_type end;
  perform net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || k, 'Content-Type', 'application/json'),
    body := jsonb_build_object(
      'from', '퀘스트 신고 알림 <onboarding@resend.dev>',
      'to', jsonb_build_array('wonwoonc10@gmail.com'),
      'subject', '[퀘스트] 새 신고 #' || new.id || ' (' || kind || ')',
      'text', '신고 번호: ' || new.id
        || E'\n대상: ' || case when new.target_type = 'user' then kind else new.target_type || ' ' || new.target_id end
        || E'\n사유: ' || coalesce(nullif(new.reason, ''), '(없음)')
        || E'\n시각: ' || to_char(new.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI')
        || E'\n\n처리: Supabase → Table Editor → reports 에서 이 신고의 target_type·target_id 를 확인해, 스토리·답글이면 posts·replies 에서 hidden 을 true 로 바꾸고, 계정이면 필요에 따라 조치한 뒤 reports 의 status 를 done 으로 바꿔 주세요.'));
  return new;
end $$;
drop trigger if exists reports_notify on public.reports;
create trigger reports_notify after insert on public.reports for each row execute function public.reports_notify();

-- 적용 확인: 함수 본문에 이메일·글 내용을 읽는 부분(auth.users, posts, replies, profiles_pub)이 없어야 한다.
-- select prosrc from pg_proc where proname = 'reports_notify';
