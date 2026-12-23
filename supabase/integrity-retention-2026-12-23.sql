-- 정합성 점검 기록(integrity_issues) 90일 보관 후 파기 (2026-12-23)
-- 배경: public.integrity_issues는 run_at·user_id·detail(이벤트 props 사본 포함)을 담는데
--   90일 파기 잡(events-retention-90d) 대상이 아니어서 계속 쌓였다 → 처리방침 3항
--   "서비스 이용 기록(이벤트) 수집일로부터 3개월 보관 후 파기"에 맞춰 run_at이 90일 지난 행을 매일 지운다.
-- Supabase 대시보드 → SQL Editor → New query 에 전체를 붙여넣고 Run. 여러 번 실행해도 안전하다.
-- 먼저 events.sql(pg_cron·integrity_issues 표)이 실행돼 있어야 한다(pg_cron은 이미 켜져 있음).
-- events.sql 전체를 다시 실행해도 같은 효과다.
-- 같은 jobname으로 다시 실행하면 기존 잡의 schedule·command가 그 자리에서 갱신된다(중복 잡이 생기지 않는다).

create index if not exists integrity_issues_run_at on public.integrity_issues (run_at);

-- 매일 한국 시간 04:30(UTC 19:30) 정합성 점검 기록 파기
select cron.schedule('integrity-issues-retention-90d', '30 19 * * *', $$delete from public.integrity_issues where run_at < now() - interval '90 days'$$);

-- 실행할 때 한 번 바로 정리해 둔다(이후로는 위 스케줄이 매일 지운다)
delete from public.integrity_issues where run_at < now() - interval '90 days';

-- 적용 확인:
--   select jobname, schedule, active, command from cron.job where jobname = 'integrity-issues-retention-90d';
--   select count(*) filter (where run_at < now() - interval '90 days') as older_than_90d, count(*) as total from public.integrity_issues;
--   select jobid, status, start_time, end_time from cron.job_run_details order by start_time desc limit 10;
