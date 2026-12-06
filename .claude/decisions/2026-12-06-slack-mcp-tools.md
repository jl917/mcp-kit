# Slack MCP 도구 15개 추가

- 작업 브랜치: `feat/slack-tools`
- 커밋: (이 기록과 같은 커밋)
- 날짜: 2026-12-06

## 1. 요청

Slack 관련 MCP 기능 확장. 처음에는 "우선 환경을 셋팅"이었고, 그 결과물을 되돌리고
브랜치만 다시 잡은 뒤, 아래 두 묶음의 도구를 구현하는 요청으로 바뀌었습니다.

- A. 기본 Slack 제어 8개 — `slack_send_message`, `slack_search_messages`,
  `slack_get_thread`, `slack_reply_thread`, `slack_list_channels`,
  `slack_get_channel_history`, `slack_get_user_info`, `slack_add_reaction`
- B. 업무 자동화 7개 — `slack_summarize_channel`, `slack_summarize_thread`,
  `slack_extract_action_items`, `slack_find_decisions`, `slack_daily_report`,
  `slack_find_unanswered`, `slack_project_status`.
  **"어느 채널 기준으로 할지를 사용자가 정하도록 args로 추가"** 가 명시된 요구사항입니다.

작업 도중 "slack api를 사용해서 공식 api랑 통신하도록 합니다"가 추가로 왔고, 이미
그 방향(`https://slack.com/api` 직접 호출)으로 진행 중이어서 설계를 바꾸지 않았습니다.

## 2. 주고받은 질문

### Q1. B 그룹의 "요약"을 누가 수행할 것인가 — 답변 없음

묻지 않고 진행했습니다. 가정은 **도구가 요약문을 쓰지 않고 재료만 돌려준다**는 것이고,
근거는 03-architecture의 불변식입니다 — `src/common/agent`(langchain·deepagents)는
테스트 전용이고 `dist/`에 들어가면 안 되므로, 서버 안에서 LLM을 부르면 배포 번들에
LLM 의존성이 끌려 들어옵니다. 그래서 B 그룹은 대화·참여자 집계·스레드 묶음·낱말이
걸린 후보를 모아 주고 문장은 호출한 모델이 씁니다.

이 가정이 틀렸다면(서버가 직접 요약문을 만들어야 한다면) 되돌릴 범위가 큽니다 —
의존성 추가, `tsup.config.ts`의 `noExternal` 재검토, LLM 자격 증명 환경 변수가 함께
필요합니다. 4번에 다시 적었습니다.

### Q2. `slack_search_messages`에 사용자 토큰을 요구해도 되는가 — 답변 없음

Slack의 `search.messages`는 봇 토큰을 거절합니다(`not_allowed_token_type`). 이 제약은
우리가 고를 수 있는 것이 아니어서 환경 변수를 `SLACK_BOT_TOKEN`/`SLACK_USER_TOKEN`
둘로 나누고, 검색만 사용자 토큰을 먼저 고르게 했습니다.

### Q3. B 그룹의 채널 인자 형태 — 답변 없음

"어느 채널 기준으로 할지를 args로"는 받았지만 단일/복수 여부는 정해지지 않았습니다.
`slack_daily_report`만 쉼표로 이은 복수(`channels`), 나머지 여섯은 단일(`channel`)로
정했습니다. 근거는 4번에 적었습니다.

## 3. 스스로 내린 결정

### D1. `@slack/web-api`를 쓰지 않고 `fetch`로 직접 호출

- 근거: `src/tmdb/`가 이미 같은 방식입니다(02-tech-stack). 의존성을 추가하면 번들에
  인라인되어 `dist/` 크기가 늘고, 02-tech-stack의 "새 패키지를 어느 필드에 넣는가"
  판단과 사전 승인이 필요합니다. 쓰는 메서드가 10개뿐이라 SDK가 주는 이점이 작습니다.
  이번 변경으로 추가된 의존성은 **없습니다**.
- 뒤집으면: `package.json`에 `@slack/web-api`를 `devDependencies`로 넣고
  `src/slack/client.ts`를 `WebClient` 호출로 바꿉니다. `messages.ts`·`users.ts`·
  `channels.ts`·`team.ts`가 `slackGet`/`slackPost`만 쓰므로 그 두 함수만 교체하면 됩니다.

### D2. Slack 토큰은 빌드에 심지 않음

- 근거: TMDB는 `tsup.config.ts`가 `__TMDB_API_KEY__`를 번들에 심습니다. 그 키는 공개용
  읽기 전용이라 그렇게 할 수 있었지만, Slack 토큰은 워크스페이스의 대화 읽기와 쓰기
  권한을 함께 쥡니다. 번들에 심으면 npm에서 패키지를 받은 누구나 워크스페이스에
  들어올 수 있습니다.
- 뒤집으면: 뒤집지 않는 편을 강하게 권합니다. 굳이 한다면 `src/tmdb/embedded.ts`와
  같은 구조를 `src/slack/`에 만들고 `tsup.config.ts`의 `define`에 키를 추가해야 합니다.

### D3. 요약·추출 도구는 재료만 돌려줌 (Q1의 가정을 코드로 굳힌 결정)

- 근거: Q1에 적은 번들 제약. 더해서, MCP 도구가 재료를 주고 호출한 모델이 쓰는 쪽이
  요약 길이·형식·언어를 사용자가 그때그때 지시할 수 있어 쓸모가 큽니다.
- 뒤집으면: `src/tools/slack-digest.ts`·`slack-insight.ts`의 핸들러가 재료를 만든 뒤
  LLM을 부르는 단계를 추가해야 합니다. 03-architecture의 불변식과 충돌합니다.

### D4. 할 일·결정·진행 상황은 낱말 기반 "후보"로 돌려줌

- 근거: 분류를 코드로 확정하면 틀린 분류를 모델이 바로잡을 수 없습니다. 걸린 낱말을
  `matchedKeywords`에, 쓰인 묶음 전체를 `keywords`에 함께 담아 모델이 잘못 걸린 후보를
  버릴 수 있게 했습니다. 낱말 묶음은 `src/slack/analyze.ts`의 `KEYWORD_SETS`에 있습니다.
- 뒤집으면: `KEYWORD_SETS`를 고치면 후보 범위가 바뀝니다. 응답 `keywords`와
  README·SKILL.md의 설명이 함께 움직여야 합니다.

### D5. 미응답 판정 기준 — 최상위 + 질문 + 스레드 답글 0 + 리액션 0

- 근거: 리액션은 "봤다"는 가벼운 확인 표시로 쓰여 응답으로 보는 쪽이 기본값으로
  맞습니다(`ignoreReactions`로 뒤집을 수 있음). 스레드가 아니라 채널에서 답하는 팀도
  있어, 질문 뒤 `followUpMinutes`(기본 60) 안의 다른 사람 발언 수를
  `followUpsInChannel`에 실어 최종 판단을 모델에게 넘겼습니다.
- 질문 판정은 추정입니다 — 물음표, 한국어 의문 어미(`나요`·`까요`·`인가요`·
  `가능할까요` 등), 영어 의문사 시작. 한국어 메시지가 물음표를 자주 빼기 때문에 어미를
  함께 봅니다.
- 뒤집으면: `src/slack/analyze.ts`의 `isQuestion()`과 `findUnanswered()`를 고칩니다.

### D6. `slack_daily_report`만 채널 복수, 나머지는 단일

- 근거: 일일 보고서는 "개발팀 오늘 업무 보고서"처럼 여러 채널을 한 장으로 묶는 것이
  요청의 활용 예시였습니다. 반대로 요약·추출은 한 채널(또는 한 스레드)에 대한 질문이고,
  단일 인자가 스키마와 결과를 단순하게 유지합니다.
- 채널 하나를 읽지 못해도 나머지는 돌려주고 `failures`에 이유를 남깁니다. 권한 없는
  채널 하나 때문에 보고서 전체가 비면 어디가 문제인지도 알 수 없습니다.
- 뒤집으면: `src/tools/slack-digest.ts`·`slack-insight.ts`의 `channel`을 `channels`로
  바꾸고 `collectMultiChannelDigest()`를 쓰도록 고칩니다. 도구 `name`은 그대로 두되
  **스키마 필드를 지우는 것은 금지**이므로(09-safe-change-rules) `channels`를 더하는
  방향이어야 합니다.

### D7. 추출 도구는 채널 기간과 스레드 하나를 모두 받음

- 근거: "이 논의의 핵심만 정리해 줘"는 스레드, "오늘 개발팀 할 일"은 채널입니다.
  `threadTs`를 주면 스레드만 보고 `window`가 `null`이 됩니다(`scope` 필드로 구분).
- 뒤집으면: `src/slack/digest.ts`의 `collectScope()`에서 분기를 지웁니다.

### D8. 도구를 네 파일로 나눔

- 근거: 04-coding-rules가 도구 정의 파일을 200줄 이내로 권합니다. 15개를 한 파일에
  담으면 넘습니다. `slack.ts`(쓰기 3) / `slack-read.ts`(읽기 5) /
  `slack-digest.ts`(요약 3) / `slack-insight.ts`(추출 4)로 나누고, 공유 스키마와
  `fail()`·`json()` 헬퍼는 `slack-schema.ts`에 모았습니다.
- 뒤집으면: 파일을 합치고 `src/tools/index.ts`의 import를 고칩니다.

### D9. `UTILS_ENV_KEYS`에 `SLACK_BOT_TOKEN`만 추가

- 근거: 복사해 쓰는 MCP 클라이언트 설정에는 기본 경로 하나만 있으면 됩니다. 검색을
  쓰는 사람만 `SLACK_USER_TOKEN`을 더하면 되고, 그 사실은 README·SKILL.md에 적었습니다.
- 뒤집으면: `src/tools/index.ts`의 `UTILS_ENV_KEYS`와 README의 `env` 블록을 함께 고칩니다.

### D10. 사용자 이름 해석은 `users.info` + 프로세스 캐시

- 근거: `users.list`로 구성원 전체를 받으면 호출 한 번으로 끝나지만 큰 워크스페이스에서
  수천 명을 끌어옵니다. 한 채널의 기간 안에 등장하는 발화자는 보통 5~20명이라
  `users.info`를 사람 수만큼(동시 8개씩) 부르고 캐시하는 쪽이 가볍습니다. 이름으로
  사람을 찾는 경로(`findUserByName`)만 `users.list`를 씁니다 — Slack에 표시 이름으로
  찾는 메서드가 없습니다.
- 뒤집으면: `src/slack/users.ts`의 `resolveUserNames()`가 `fetchDirectory()`를 쓰도록
  바꿉니다.

### D11. 고유 주소는 `auth.test` 한 번으로 조립

- 근거: `chat.getPermalink`를 메시지마다 부르면 100줄짜리 요약에 100번 더 호출합니다.
  영구 링크 형식이 `<워크스페이스>/archives/<채널>/p<점을 뺀 ts>`로 고정되어 있어
  워크스페이스 주소만 한 번 받아 두면 직접 만들 수 있습니다. 주소를 읽지 못하면
  `permalink`가 빠지고 본문은 그대로 돌아갑니다.
- 뒤집으면: `src/slack/team.ts`의 `buildPermalink()`를 `chat.getPermalink` 호출로 바꿉니다.

## 4. 판단이 필요한 지점

되돌리기 비용이 큰 것부터 적습니다.

1. **도구 이름 15개** — `src/tools/`의 `name`은 MCP 공개 계약이라 배포 후 바꿀 수
   없습니다(09-safe-change-rules: 이름 변경 금지, 새 도구 추가 후 기존 도구에 폐기
   안내를 내보내는 방식만 허용). 요청에 적힌 이름을 그대로 썼으니 지금 확인해 주십시오.
2. **B 그룹이 요약문을 쓰지 않는 것**(D3/Q1) — 서버가 직접 요약해야 한다면 설계를
   다시 잡아야 합니다. 의존성·번들·자격 증명이 함께 걸립니다.
3. **`slack_search_messages`가 사용자 토큰을 요구하는 것**(Q2) — Slack의 제약이지만,
   사용자 토큰을 발급·보관하지 않는 정책이라면 이 도구는 쓸 수 없습니다.
4. **낱말 묶음의 내용**(D4) — 팀이 쓰는 표현에 맞춰 늘리거나 줄이는 것이 자연스럽습니다.
   지금 값은 일반적인 한국어·영어 업무 표현을 넣은 출발점입니다.
5. **`slack_daily_report`의 복수 채널 인자**(D6) — 다른 도구도 복수로 받아야 하는지.

## 5. 하지 않은 것

- **유효한 Slack 토큰으로 실제 데이터를 받아 보지 않았습니다.** 토큰이 없어 응답을
  다루는 검증은 모두 모킹한 Slack Web API로 했습니다. 가짜 토큰으로 실제 엔드포인트까지
  요청이 도달하는 것은 확인했지만(6번), 응답 필드 이름이 문서와 맞는지는 확인하지
  못했습니다. 스코프 이름, 오류 코드, 응답 필드는 Slack 문서에 대한 기존 지식으로
  적었고, Context7로 교차 확인하려 했으나 월 쿼터가 초과되어 **공식 문서로 재확인하지
  못했습니다**. 실제 토큰으로 한 번 돌려 보는 검증이 남아 있습니다.
- **파일 업로드·이모지 목록·채널 생성·사용자 그룹·Socket Mode·이벤트 구독**은 요청에
  없어 넣지 않았습니다.
- **메시지 수정·삭제**(`chat.update`, `chat.delete`)도 요청에 없어 넣지 않았습니다.
- **스레드 답글을 채널 대화 내역에서 자동으로 따라가지 않습니다.** `conversations.history`는
  스레드 부모만 주므로, 요약 재료에는 답글 본문이 빠집니다(부모의 `replyCount`로 몇 개가
  달렸는지는 알 수 있음). 답글까지 필요하면 `slack_get_thread`를 따로 부릅니다. 자동으로
  모든 스레드를 펼치면 호출 수가 스레드 수만큼 늘어나 기본 동작으로 두지 않았습니다.
- **호출 제한 자동 재시도를 넣지 않았습니다.** 429를 받으면 기다릴 초를 오류 메시지에
  담아 돌려주고, 재시도 판단은 호출한 쪽에 맡깁니다.
- **발견했지만 고치지 않은 것**: 설치된 Node가 `v22.22.0`인데 `.nvmrc`는 `v24.10.0`을
  지정합니다. 검증은 v22에서 통과했고, 이번 변경과 무관하므로 건드리지 않았습니다.

## 6. 검증 결과

CI와 같은 순서로 전부 돌렸습니다.

| 명령 | 결과 |
|---|---|
| `pnpm lint` | 0 errors, 0 warnings (76 files) |
| `pnpm format:check` | 통과 |
| `pnpm typecheck` | 통과 |
| `pnpm test` | 351 passed, 0 failed, 4 skipped (`agent.test.ts`). 작업 전 180 → 351 |
| `pnpm build` | 성공 (ESM·CJS·DTS) |

- `src/tools/openai-schema.test.ts`의 도구 수를 10 → 25로 올렸고, 새 도구 15개 모두
  OpenAI 도구 가이드 적합성 검사(모든 필드 `required`, 금지 키워드 없음, 모든 필드에
  `description`)를 통과했습니다. 이 파일의 테스트가 31 → 76개로 늘었습니다.
- `src/tools/slack.test.ts`는 15개 핸들러 전부를 모킹한 Slack Web API로 호출해
  36개 테스트로 검증합니다. 전송 대상 해석(채널/사람), 기간이 `oldest`·`latest`로
  변환되는지, 시스템 메시지 제외, 오래된 순 정렬, Slack 오류 코드 전달,
  자격 증명 없을 때 호출 전 실패를 포함합니다.
- 도메인 계층은 `src/slack/`의 `client.test.ts`(25) · `normalize.test.ts`(22) ·
  `query.test.ts`(14) · `analyze.test.ts`(22) · `digest.test.ts`(7)로 덮었습니다.
- 작성 도중 테스트 쪽 실수 두 건을 잡았습니다. epoch 상수를 잘못 적어 실패한 것과,
  픽스처의 Slack id를 `C1`처럼 짧게 써서 `resolveTarget()`이 id로 알아보지 못한 것
  (실제 id 형식인 `C01DEV0001`로 고침). 둘 다 테스트 쪽 문제였고 구현은 그대로입니다.

빌드된 번들로 확인한 것:

- `dist/index.cjs`가 도구 25개를 내보내고 그중 `slack_` 15개가 요청한 이름과 같습니다.
- `dist/server.js`에 stdio로 `initialize` → `tools/list`를 보내 25개를 받았습니다.
  `slack_find_unanswered`의 JSON Schema에서 9개 필드가 모두 `required`이고,
  `mentioning`이 `{"anyOf":[{"type":"string"},{"type":"null"}]}` + `description`으로
  나가는 것을 확인했습니다.
- `dist/cli.js slackListChannelsTool`(토큰 없음) →
  `Error: Slack credentials missing — set SLACK_BOT_TOKEN ... or SLACK_USER_TOKEN ...`
- `SLACK_BOT_TOKEN=xoxb-fake dist/cli.js slackGetUserInfoTool U01JANE001 3000` →
  `Error: Slack rejected users.info: invalid_auth`. 가짜 토큰이라 인증은 실패했지만
  **요청이 실제 `https://slack.com/api`까지 도달해 Slack의 오류 코드가 그대로
  전달되는 것**을 확인했습니다.

유효한 토큰으로 실제 데이터를 받아 보는 검증은 아직 남아 있습니다 (5번 참고).
