# Supabase SQL 적용 이력 대장

운영 Supabase 프로젝트(`rqoghflmyxpoqrhydgce`)에 실행하는 SQL 파일 목록입니다.
파일 날짜 순으로 적습니다. **SQL을 실행한 날은 이 표의 "운영 적용일"에 적습니다.**
적용일을 적을 때는 실제로 실행한 날만 쓰고, 확인하지 못한 것은 "미확인"으로 둡니다.

- 파일 날짜: 각 SQL 파일이 저장소에 처음 들어온 날(커밋 날짜, 내용에 날짜가 있으면 그 날짜)
- "적용 확인"은 2026-12-23 출시 전 보안 점검에서 실제 동작으로 확인한 것입니다(정확한 실행일은 기록이 없어 비어 있음).
- 새 SQL 파일을 만들면 이 표의 맨 아래에 한 줄을 더하고, 운영에 실행한 뒤 적용일을 적습니다.

| 순서 | 파일 | 파일 날짜 | 내용 | 먼저 실행할 파일 | 운영 적용일 | 상태(2026-12-23) |
|---|---|---|---|---|---|---|
| 1 | `setup.sql` | 2026-11-11 | 계정별 기록 표(user_state)·RLS·회원 탈퇴 함수 | - | (미기록) | 적용 확인 |
| 2 | `community.sql` | 2026-11-11 | 커뮤니티 표(스토리·답글·공감·팔로우·차단·신고)와 RLS | setup | (미기록) | 적용 확인(구판) |
| 3 | `community-2.sql` | 2026-11-11 | 사진 저장소·열람 함수(media_visible)·운영자 숨김·신고 메일 | community | (미기록) | 적용 확인(2026-12-17 이전 판본) |
| 4 | `ranking.sql` | 2026-11-22 | 랭킹·경험치 서버 계산(rank_stats·rank_daily) | setup, community | (미기록) | 적용 확인 |
| 5 | `events.sql` | 2026-11-22 | 사용 이벤트 표(events)·정합성 점검·**2026-12-23 추가: pg_cron `daily-integrity` + 90일 지난 이벤트 파기 `events-retention-90d` + 90일 지난 정합성 점검 기록 파기 `integrity-issues-retention-90d`** | setup, ranking | (미기록·추가분 2026-12-23) | 구판 적용 확인. **2026-12-23 추가분 중 `daily-integrity`(0 19 * * *)·`events-retention-90d`(30 19 * * *)는 적용 확인(2026-12-23 Y 실행): pg_cron 설치, 두 스케줄 active, `older_than_90d=0`(전체 2,260건). `integrity-issues-retention-90d`는 미적용 → Y가 `integrity-retention-2026-12-23.sql` 실행** |
| 6 | `profile-limits.sql` | 2026-11-22 | 프로필 이름 20자·소개 80자 상한 | community | (미기록) | 적용 확인(서버 상한 동작) |
| 7 | `future-time.sql` | 2026-11-22 | 스토리·답글 미래 시각 보정 | community | (미기록) | 적용 확인(미래 시각 보정 동작) |
| 8 | `fix-2026-11.sql` | 2026-11-26 | 사용 통계(log_events)·랭킹 조작 방지·이전 기록 보관(user_state_versions) | setup, community, ranking, events | (미기록) | 적용 확인(사용자 확인 2026-11-26) |
| 9 | `push.sql` | 2026-11-26 | 알림 목록 표(push_due)·set_push_plan | setup, fix-2026-11 | (미기록) | 적용 확인(사용자 확인 2026-11-26) |
| 10 | `handles.sql` | 2026-11-27 | ID(핸들) 표·규칙·ID 로그인용 조회 함수 | setup, community | (미기록) | 적용 확인 |
| 11 | `story-only-me.sql` | 2026-12-17 | 나만 보기 스토리 글·사진 열람 차단(posts read·media_visible) | community-2 | (미기록) | 2026-12-23 보안 점검에서 노출 재현 → **15번(`security-2026-12-23.sql`) 실행으로 대체 적용(2026-12-23 보안 재시험 통과)**. 11번은 따로 실행하지 않아도 된다 |
| 12 | `achieve-area.sql` | 2026-12-20 | 달성 퀘스트 공개 목록에 영역(a) 추가(rank_calc) | ranking, fix-2026-11, events | (미확인) | 미확인. 이 파일 뒤에 rank-weekly-activity.sql을 실행했다면 이 파일 → rank-weekly-activity 순서로 다시 실행 |
| 13 | `rank-weekly-activity.sql` | 2026-12-21 | 주간 랭킹은 활동 경험치만·전체 하루 상한 4,000(rank_calc) | achieve-area, fix-2026-11 | (미확인) | 미확인 |
| 14 | `nick-12.sql` | 2026-12-22 | 프로필 이름 12자(새로 정하거나 바꿀 때만) | community-2, profile-limits | (미기록) | 적용 확인 |
| 15 | `security-2026-12-23.sql` | 2026-12-23 | 나만 보기 글·사진 차단 + 사진 경로 '.' 규칙(media_visible) + user_state 10MB 상한 | setup, community, community-2 | (Y 실행 2026-12-23) | **적용 확인(2026-12-23 보안 재시험 통과): 나만 보기 글·사진·답글·공감 타 계정 차단, 새 사진 경로 서명 규칙, 기록 10MB 상한** |
| 16 | `reset-my-data.sql` | 2026-12-23 | 기록 전체 삭제 때 내 스토리·답글·공감·팔로우·차단·공개 프로필·랭킹·이전 버전 보관본을 지우는 함수(reset_my_data, clear_my_versions) | community, ranking | (미실행) | 미적용. 실행 전에는 로그인 계정의 기록 전체 삭제가 서버 오류로 멈춘다(기기 기록도 지우지 않음) |
| 17 | `reports-notify-2026-12-23.sql` | 2026-12-23 | 신고 알림 메일 최소화 A안: `reports_notify()`가 신고 번호·대상 종류·대상 id(계정 신고는 생략)·신고 사유·시각·처리 안내만 발송(이메일·계정 ID·글 내용 제거) | community, community-2 | (Y 실행 대기) | 미적용 → Y가 SQL Editor에서 실행 |
| 18 | `integrity-retention-2026-12-23.sql` | 2026-12-23 | 정합성 점검 기록(integrity_issues)을 `run_at` 기준 90일 보관 후 파기: 인덱스 `integrity_issues_run_at` + pg_cron `integrity-issues-retention-90d`(30 19 * * * = KST 04:30) + 실행 시 1회 삭제 | events | (Y 실행 대기) | 미적용 → Y가 SQL Editor에서 실행 |
| 19 | `nick-10.sql` | 2026-12-26 | 프로필 이름 10자(새로 정하거나 바꿀 때만). nick-12 트리거를 지우고 바꾼다 | nick-12 | (미실행) | — |

## 실행 순서 메모

- 처음부터 새로 올릴 때: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11(또는 15) → 12 → 13 → 14 → 15 → 16 → 17 → 18.
- 11번(`story-only-me.sql`)과 15번(`security-2026-12-23.sql`)은 둘 다 나만 보기 규칙을 담고 있습니다. 15번에는 2026-12-23 사진 경로 규칙과 기록 크기 상한이 함께 있으므로, **지금은 15번을 한 번 실행하면 11번 내용까지 함께 적용됩니다.**
- `ranking.sql`·`fix-2026-11.sql`·`achieve-area.sql`은 서로 `rank_calc` 함수를 다시 정의합니다. 나중에 파일을 다시 실행하면 최신 순서(achieve-area → rank-weekly-activity)를 지켜 주세요.
- 구판 `community.sql`에는 나만 보기 조건이 없습니다. 다시 실행하면 15번(또는 11번)을 이어서 실행해야 합니다.
- `events.sql`은 2026-12-23에 `daily-integrity` 주석을 풀고 90일 지난 이벤트 파기(`events-retention-90d`, UTC 19:30 = KST 04:30) 스케줄을 추가했습니다. 같은 날 Y가 pg_cron을 켜고 `events.sql`을 다시 실행해 운영 DB에 적용됐습니다(두 스케줄 `active=true`, `older_than_90d=0`/전체 2,260건 확인, 2026-12-23). events 표가 2026-11-22에 만든 주석까지 90일이 지난 행이 아직 없어 실행 시 정리는 0건이었고, 이르면 2027-02-20 무렵부터 매일 KST 04:30 스케줄이 90일 넘은 행을 지웁니다. 첫 자동 실행은 2026-12-24 KST 04:00(`daily-integrity`)·04:30(`events-retention-90d`)이므로 다음 날 `cron.job_run_details`에 `succeeded` 기록이 남는지 한 번 확인합니다.
- 같은 날 보안 담당 확인으로 `integrity_issues`(정합성 점검 기록, `user_id`·`detail`에 완료 이벤트 props 사본 포함)도 보관 기한이 필요해졌습니다. `events.sql`에 인덱스 `integrity_issues_run_at`과 `integrity-issues-retention-90d`(30 19 * * *, `run_at` 기준 90일 초과 삭제) 스케줄을 더했고, 운영 DB에는 18번 `integrity-retention-2026-12-23.sql`을 실행하면 됩니다. `events-retention-90d` 잡은 이미 등록된 이름 그대로 `cron.schedule`을 다시 실행해도 같은 jobid의 잡이 갱신되므로(중복 잡이 생기지 않음) 두 잡은 독립적으로 둡니다. 처리방침 3항 문구는 그대로 두고 구현을 문구에 맞췄습니다.
- `events-retention-90d`·`integrity-issues-retention-90d`·`daily-integrity`는 모두 같은 jobname으로 `cron.schedule`을 다시 실행하면 기존 잡의 schedule·command가 갱신됩니다(pg_cron `cron_schedule_named`: `jobname` 충돌 시 update).

## 적용 확인 방법

```sql
-- 나만 보기 글 읽기 정책에 onlyMe 조건이 있는지
select polname, pg_get_expr(polqual, polrelid) as using_expr
from pg_policy where polrelid = 'public.posts'::regclass and polname = 'posts read';

-- 사진 열람 함수가 onlyMe와 새 경로('.') 규칙을 쓰는지
select prosrc from pg_proc where proname = 'media_visible';

-- 기록 크기 상한 제약이 있는지
select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.user_state'::regclass and conname = 'user_state_data_size';

-- 신고 메일 함수에 이메일·글 내용 조회가 없는지(A안: auth.users·posts·replies 문자 없음)
select prosrc from pg_proc where proname = 'reports_notify';

-- pg_cron 확장과 스케줄 세 개가 등록됐는지
select extname from pg_extension where extname = 'pg_cron';
select jobname, schedule, active, command from cron.job where jobname in ('daily-integrity', 'events-retention-90d', 'integrity-issues-retention-90d');

-- 90일 지난 이벤트 행 수(0이어야 함)와 정합성 점검 기록 행 수(0이어야 함), 최근 실행 기록
select count(*) filter (where received_at < now() - interval '90 days') as older_than_90d, count(*) as total from public.events;
select count(*) filter (where run_at < now() - interval '90 days') as older_than_90d, count(*) as total from public.integrity_issues;
select jobid, status, start_time, end_time from cron.job_run_details order by start_time desc limit 10;
```
