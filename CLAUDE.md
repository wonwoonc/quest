# 작업 규칙 (Claude가 매 대화 시작 때 읽음)

## 대화
- 한국어로 짧게 답한다. 어려운 말 대신 쉬운 말을 쓴다 (예: "토스트" → "아래 잠깐 뜨는 알림").
- 지어내지 않는다. 확인 못 한 내용은 확인 못 했다고 말한다.
- 요청이 애매하면 만들기 전에 한 줄로 확인한다. 사용자가 해결책 대신 문제("한눈에 이해가 안 돼")를 말하면, 무엇을 바꿀지 먼저 확인한다.

## 작업 순서 (자원 아끼기)
1. **디자인·화면 모양 변경은 시안 먼저.** 코드는 건드리지 않고 캡처로 2~3안을 보여 준다. 사용자가 고른 뒤에만 코드를 고친다.
2. **여러 요청은 모아서 한 번에.** 고친 뒤 빌드·테스트는 한 번만 돌린다.
3. **시안·캡처·적용은 출시판(로그인 계정) 기준이 우선이다.** 문구·화면이 체험판·데모와 다르면 출시판 모습으로 보여 주고, 데모로만 확인했으면 그렇다고 말한다.
4. **캡처는 PC 1장과 폰 1장, 모두 2장이 기본이다.** 작은 폰(320px)은 문제와 관련 있을 때만 더 찍는다.
5. **커밋은 수정마다 한다. 푸시와 테스트판 갱신은 사용자가 "올려"라고 할 때만 한다.**
   - 올릴 때: `npm run build` → `npm test` → 커밋 → `git push origin HEAD:main` (출시판에만 반영).
   - **테스트판 갱신은 멈춤(2026-12-23부터).** 사용자가 테스트판도 올리라고 할 때만 artifact(`dist/quest-artifact.html`, 이름 "퀘스트 테스트판")를 다시 게시한다. 주소: https://claude.ai/artifact/VecMpSALhBcdGdRZqWgfVq (새로 만들지 말고 이 주소에 게시).
6. 시안·검사용 스크립트는 저장소 밖(scratchpad)에 둔다. 저장소에 캡처 파일을 넣지 않는다.
7. **Supabase에서 실행할 SQL은 파일만 주지 않는다.** 채팅에 전체를 코드 블록으로 띄워 바로 복사할 수 있게 하고, 실행 절차(어느 화면 → 어느 버튼 → 성공하면 무엇이 보이는지)를 번호를 붙여 구체적으로 적는다. 환경 변수·대시보드 설정도 같은 방식으로 적는다.

## 화면 규칙
- 새 UI에는 이모지 대신 SVG 아이콘을 쓴다.
- 색·모양은 `DESIGN.md`를 따른다.

## 코드 구조 (요약)
- 앱: `src/legacy-app.js` (상태 `S`, `render`, `openSheet`/`closeSheet0`, `run()`)
- CSS: `src/shell.html`. 새 CSS는 마지막 `</style>` 앞에 붙인다.
- 보상·레벨: `src/economy.js` (경제 정책 3, `ECONOMY.md` 참고)
- 빌드: `npm run build` → `dist/quest.html`(테스트판, 게시용은 `dist/quest-artifact.html`), `dist/quest-demo.html`(데모), `dist/cloudflare/`(출시판)
- 테스트: `npm test`. 96번 "오픈채팅 주소 없음"은 예정된 실패(TODO)다.

## 보안·출시 전 규칙 (반드시 지킴)
- Supabase secret/service_role 키, DB 비밀번호를 코드나 대화에 넣지 않는다. publishable 키는 괜찮다.
- 서버 비밀값(SUPABASE_SERVICE_ROLE_KEY, PORTONE_API_SECRET, PORTONE_WEBHOOK_SECRET, ANTHROPIC_API_KEY, VAPID_PRIVATE_KEY, PUSH_CRON_SECRET)은 Cloudflare 환경 변수에만 둔다.
- Google client secret은 Supabase 화면에만 넣는다. Resend 키는 사용자가 직접 `vault.create_secret`로 넣는다.
- 계정 만들기·비밀번호 입력은 대신 하지 않는다.
- 비밀번호·이메일·백업 내용을 코드, 로그, 이벤트, 커밋에 남기지 않는다.
- 저장소는 비공개로 둔다. 원격 `review` 브랜치 삭제가 막혀 있어도 우회하지 않는다.
- `[결정 #N 대기]` 부분은 구현하지 않는다. 운영 데이터는 지우거나 바꾸지 않는다. 스테이징 전용 항목은 건너뛴다.
- 약관 등 법률 문구는 변호사 검토 전 초안이다. 시행일은 비워 둔다.
- Q-L32는 바꾸지 않는다.
