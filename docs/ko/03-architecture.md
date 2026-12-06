# 3. 프로젝트 아키텍처 및 디렉토리 역할

## 최상위 디렉토리 구조

```
mcp-kit/
├── src/
│   ├── index.ts        # 라이브러리 진입점
│   ├── server.ts       # MCP 서버 진입점 (stdio)
│   ├── cli.ts          # CLI 진입점
│   ├── agent.test.ts   # 실제 LLM 테스트 (기본 test에서 제외)
│   ├── tools/          # MCP 도구 정의
│   ├── exchange/       # 환율 스크레이핑 도메인
│   ├── tmdb/           # TMDB 영화 조회 도메인
│   ├── system/         # 기계 상태 도메인 (배터리 / 메모리 / CPU / 디스크)
│   ├── slack/          # Slack Web API 도메인 (메시지 / 스레드 / 채널 / 재료 수집)
│   └── common/         # 공유 키트 (별도 배포 없음, 번들에 인라인)
├── docs/               # Rspress 문서 사이트 콘텐츠
├── scripts/            # Rspress 플러그인
├── skills/             # 손으로 쓴 SKILL.md
├── .github/workflows/  # CI/CD 파이프라인
├── package.json        # 단일 패키지 설정 (@julong/mcp-kit)
├── tsconfig.json       # TypeScript 설정 (@/* → src/*)
├── tsup.config.ts      # 번들 설정
├── rstest.config.ts    # 테스트 설정
├── rslint.config.ts    # 린트 설정
├── rspress.config.ts   # 문서 사이트 설정
├── netlify.toml        # Netlify 배포 설정
├── release-please-config.json      # release-please 설정 (단일 패키지)
├── .release-please-manifest.json   # 현재 버전 추적
└── CLAUDE.md           # AI 어시스턴트용 프로젝트 컨텍스트
```

## 계층별 책임 분리

### `src/common/` — 공유 키트 (내부 전용, 별도 배포 없음)

별도 패키지가 아니라 같은 소스 트리의 모듈입니다. `tsup`이 `noExternal`로 전부 인라인하므로 빌드 결과물 안에만 존재합니다.

```
src/common/
├── kit/
│   ├── tool.ts     # 도구 정의: toolDef(), defineTool(), AnyToolDef 타입, text() 헬퍼
│   ├── server.ts   # MCP 서버: createMcpServer(), startServer(), installProcessGuards()
│   ├── cli.ts      # CLI 실행: runCli(), handleCliError()
├── agent/
│   ├── llm.ts      # createChatModel() — 환경 변수로 OpenAI 호환 채팅 모델 생성
│   ├── log.ts      # FileLogCallback, appendLog() — taskId별 .log 파일 기록
│   ├── runner.ts   # runMcpAgent(), nodeMcpServer() — MCP 서버 기동 + deep agent 실행
│   └── index.ts    # 에이전트 키트 진입점 (`@/common`이 아닌 `@/common/agent`로 사용)
├── .log/           # 에이전트 실행 로그, taskId별 파일 (gitignore 대상)
├── types.ts        # 공통 타입 (Nullable, Optional, MaybePromise)
├── constants.ts    # 공통 상수 (VERSION)
└── index.ts        # 공개 진입점 (kit/* 전체 re-export)
```

> `agent/`는 의도적으로 `index.ts`에서 **재노출하지 않습니다**. 빌드가 `noExternal`로 모든 의존성을
> 인라인하기 때문에, 재노출하면 langchain·deepagents가 배포되는 MCP 서버 번들에 끌려 들어갑니다.
> 쓰는 쪽에서 `@/common/agent` 경로로 직접 가져오며, `dist/`에는 포함되지 않습니다.
>
> 이렇게 해서 계층이 한 방향으로 유지됩니다. 에이전트를 조립하는 곳은 `src/common/agent` 하나뿐이고,
> 나머지 소스는 MCP 도구만 제공합니다. 도구를 LLM으로 검증하고 싶으면 테스트에서
> `@/common/agent`에 MCP 서버와 프롬프트를 넘겨 실행합니다 (`src/agent.test.ts` 참고).

### `src/tools/` — MCP 도구 정의

```
src/tools/
├── index.ts        # tools re-export + UTILS_ENV_KEYS (생성된 README의 env 블록)
├── exchange.ts     # exchangeRatesTool, exchangeRateTool 정의
├── exchange.test.ts
├── movie.ts        # nowPlayingMoviesTool, upcomingMoviesTool, movieRecommendationsTool 정의
├── movie.test.ts
├── system.ts       # systemBatteryTool, systemMemoryTool, systemCpuTool, systemDiskTool, systemInfoTool 정의
├── system.test.ts
├── slack-schema.ts   # Slack 도구가 공유하는 입력 스키마와 fail()/json() 헬퍼
├── slack.ts          # slack_send_message, slack_reply_thread, slack_add_reaction
├── slack-read.ts     # slack_list_channels, slack_get_channel_history, slack_get_thread, slack_search_messages, slack_get_user_info
├── slack-digest.ts   # slack_summarize_channel, slack_summarize_thread, slack_daily_report
├── slack-insight.ts  # slack_extract_action_items, slack_find_decisions, slack_find_unanswered, slack_project_status
└── slack.test.ts     # 모킹한 Slack Web API로 모든 Slack 핸들러 검증
```

### `src/exchange/` — 환율 스크레이핑 도메인

Playwright로 네이버·구글·다음을 직접 열어 환율을 읽어옵니다. `playwright`는 실행 시점에 브라우저 드라이버를 자기 패키지 경로에서 찾으므로 번들하지 않고 `dependencies`로 남겨 둡니다 (`tsup.config.ts`에서 `external` 처리).

```
src/exchange/
├── index.ts        # 포털 병렬 수집 오케스트레이션 + 타임아웃 처리
├── types.ts        # Provider / CurrencyCode / ExchangeQuote 정의
├── parse.ts        # 숫자 파싱 · 고시 단위 역산 · ExchangeQuote 생성
├── wait.ts         # 자리표시자가 실제 시세로 바뀔 때까지 대기
├── browser.ts      # Chromium 기동 및 브라우저 컨텍스트 생성
└── providers/      # naver.ts · google.ts · daum.ts 스크레이퍼
```

### `src/tmdb/` — TMDB 영화 조회 도메인

[TMDB v3 REST API](https://developer.themoviedb.org/reference/intro/getting-started)를 `fetch`로 호출합니다. 브라우저도 추가 의존성도 쓰지 않으므로 나머지 소스와 똑같이 번들에 인라인됩니다.

```
src/tmdb/
├── index.ts        # 도메인 진입점 (re-export)
├── types.ts        # TmdbMovie / MovieSummary / MovieListResult 정의와 상수
├── client.ts       # 인증 해석 · URL 조립 · 제한 시간을 둔 GET
├── genres.ts       # 장르 id → 이름 표(언어별 캐시), 장르 이름 해석
├── normalize.ts    # TMDB 원본 영화 → MovieSummary
└── movies.ts       # 상영 중 / 개봉 예정 / 추천 오케스트레이션
```

인증은 환경 변수에서 읽습니다. `TMDB_API_KEY`(v3 API 키)는 쿼리 문자열로, `TMDB_ACCESS_TOKEN`(읽기 액세스 토큰)은 Bearer 헤더로 보냅니다. 둘 다 있으면 토큰을 써서 비밀값이 URL에 남지 않게 합니다.

### `src/system/` — 기계 상태 도메인

서버가 돌고 있는 기계를 [`systeminformation`](https://systeminformation.io)으로 읽습니다. 네트워크도 자격 증명도 브라우저도 쓰지 않지만, 이 패키지는 플랫폼 명령(`ioreg`, `vm_stat`, `df` 등)을 실행하므로 읽기마다 제한 시간을 걸어 둡니다.

```
src/system/
├── index.ts        # 도메인 진입점 (재노출)
├── types.ts        # SECTIONS, BatteryInfo / MemoryInfo / CpuLoadInfo / DiskUsage / SystemSnapshot, 기본값
├── normalize.ts    # systeminformation 원본 → 위 타입으로 정리, pickPrimaryDisk()
└── collect.ts      # readBattery / readMemory / readCpu / readDisks / readSnapshot, 제한 시간
```

이 도메인의 결정 세 가지는 원본 수치가 질문과 다른 답을 주기 때문에 있습니다.

- **CPU 부하는 표본을 두 번 뜹니다.** `currentLoad()`는 앞선 호출과의 차이를 돌려주므로 프로세스의 첫 호출은 부팅 이후 평균입니다. `readCpu()`는 한 번 눌러 기준점을 잡고 `sampleMs`(최소 200ms — 그보다 짧으면 `systeminformation`이 캐시된 값을 돌려줍니다)를 기다린 뒤 다시 읽습니다.
- **메모리는 `used`가 아니라 `active`를 셉니다.** macOS·Linux의 `used`는 캐시와 버퍼를 포함해 한가한 기계도 90%대로 만듭니다. 회수 가능한 몫은 `cachedBytes`로 따로 담습니다.
- **디스크는 전부가 아니라 하나를 고릅니다.** macOS는 APFS 컨테이너 하나를 여러 볼륨으로 쪼개고 `/`에 읽기 전용 시스템 스냅샷을 올려 사용률이 3% 남짓으로 나옵니다. `pickPrimaryDisk()`는 darwin에서 `/System/Volumes/Data`, Windows에서 작업 디렉터리가 놓인 드라이브, 그 밖에서는 `/`를 고릅니다. `allDisks`를 주면 마운트된 것을 모두 돌려줍니다.

`readSnapshot()`은 요청한 항목을 동시에 읽으므로 네 항목을 다 물어도 CPU 하나를 물을 때와 비용이 비슷합니다. 실패한 항목은 `null`이 되고 이유가 `errors`에 담기는데, 이것이 "배터리를 읽지 못했다"와 "배터리가 없는 기계다"를 가릅니다.

### `src/slack/` — Slack Web API 도메인

[Slack Web API](https://docs.slack.dev/reference/methods)를 `https://slack.com/api`로 `src/tmdb/`와 같은 방식으로 `fetch`로 호출합니다. 브라우저도 추가 의존성도 쓰지 않으므로 도메인 전체가 나머지 소스처럼 번들에 들어갑니다.

```
src/slack/
├── index.ts        # 도메인 진입점 (재노출)
├── types.ts        # 기본 주소, 환경 변수 키, 상한값, Slack 원본 형태, MessageRecord / ChannelSummary / UserSummary
├── client.ts       # 자격 증명 해석, URL 조립, 제한 시간과 봉투 검사가 붙은 GET / POST
├── normalize.ts    # ts ↔ ISO 변환, 멘션·링크 표기 정리, 원본 → 위 타입
├── query.ts        # 조회 기간 해석(since / until / hours), 개수 끊기
├── team.ts         # auth.test(토큰의 주체), 고유 주소 조립
├── users.ts        # 사용자 조회와 이름 캐시, 표시 이름으로 구성원 찾기
├── channels.ts     # 채널 목록, 이름 → id 해석, 1:1 대화 열기
├── messages.ts     # 대화 내역, 스레드, 검색, 전송, 리액션
├── analyze.ts      # 질문 판정, 낱말 후보, 미응답 탐색, 스레드 묶기
└── digest.ts       # 업무 자동화 도구가 공유하는 재료 수집
```

인증은 환경 변수에서 읽습니다. `SLACK_BOT_TOKEN`(봇 토큰, `xoxb-`) 또는 `SLACK_USER_TOKEN`(사용자 토큰, `xoxp-`)이며 둘 다 `Authorization: Bearer`로 보냅니다. 호출하는 쪽이 원하는 종류를 말하지만 그것은 순서만 정합니다. 그래서 한 종류만 받는 메서드에도 다른 종류가 그대로 가고, 클라이언트가 짐작하는 대신 Slack이 `not_allowed_token_type`으로 답합니다. 사용자 토큰이 꼭 필요한 도구는 `slack_search_messages` 하나입니다 — `search.messages`가 봇 토큰을 거절합니다.

TMDB와 달리 **Slack 자격 증명은 빌드 시점에 심지 않습니다.** TMDB 키는 공개용으로 발급한 읽기 전용 키지만, Slack 토큰은 워크스페이스의 대화와 쓰기 권한을 함께 쥐고 있어 번들을 가진 사람이면 누구나 그 워크스페이스에 들어올 수 있습니다. Slack 토큰은 호출 시점에만 읽습니다.

이 도메인의 결정 네 가지는 원본 API가 질문과 다른 답을 주기 때문에 있습니다.

- **실패가 HTTP 200으로 옵니다.** Slack은 애플리케이션 수준의 오류를 본문에 담아(`ok: false`와 `channel_not_found` 같은 코드) 알리므로 상태 코드만 보면 놓칩니다. `slackCall()`이 이 봉투를 열어, 실패한 봉투를 Slack의 코드를 담은 오류로 바꿉니다. 호출 제한은 HTTP 429와 `retry-after`(초)로 오므로 기다릴 시간을 메시지에 실어, 호출한 쪽이 무작정 재시도하지 않게 합니다.
- **대화 내역은 최신 것부터 옵니다.** 요약하는 모델은 흐름을 앞에서 뒤로 따라가야 하므로 `fetchHistory()`가 오래된 순으로 정렬합니다. 시스템 메시지(`subtype`이 붙은 참여·퇴장·이름 변경)는 대화 내용이 아니므로 기본적으로 걷어냅니다.
- **메시지 본문은 사람이 읽도록 쓰여 있지 않습니다.** Slack은 `<@U123>`, `<#C1|dev>`, `<https://x|라벨>`을 그대로 내려줍니다. 두면 요약하는 모델이 `U123`을 사람으로 읽지 못하므로, `renderText()`가 아는 id는 이름으로 바꾸고(프로세스 단위 캐시는 `users.ts`) 나머지는 꺾쇠만 벗깁니다. 고유 주소는 메시지마다 `chat.getPermalink`를 부르지 않고, 한 번 받아 캐시한 `auth.test` 응답으로 조립합니다.
- **업무 자동화 도구는 LLM을 부르지 않습니다.** `src/common/agent`는 테스트 전용이고 `dist/`에 들어가면 안 되므로, 서버에서 요약하면 langchain이 배포 번들에 끌려 들어옵니다. 대신 `digest.ts`와 `analyze.ts`가 대화·참여자 집계·스레드 묶음·낱말이 걸린 후보를 모아 주고, 문장은 도구를 호출한 모델이 씁니다. `analyze.ts`는 각 후보가 **왜** 올라왔는지(`matchedKeywords`)를 함께 담아 모델이 잘못 걸린 것을 버릴 수 있게 합니다.

`findUnanswered()`는 이 도메인에서 유일하게 판단을 하는 자리입니다 — 질문으로 읽히고, 스레드 답글이 없고, 리액션도 없는 최상위 메시지입니다. 리액션은 기본적으로 가벼운 확인 표시로 봅니다. 스레드가 아니라 채널에서 바로 답하는 팀도 있어, 후보마다 `followUpMinutes` 안에 다른 사람이 채널에 남긴 발언 수를 함께 알려 주고 최종 판단은 모델에게 넘깁니다.

### `docs/` + `rspress.config.ts` — Rspress 문서 사이트

```
docs/                        # 정적 마크다운 문서 (01-*.md ~ 10-*.md)
├── index.md                 # 홈 페이지 (Rspress hero layout)
├── 01-project-overview.md
├── ...
├── 10-commands.md
└── ko/                      # 한국어 로케일
scripts/readme-docs-plugin.ts  # README → /api 페이지 변환 플러그인
rspress.config.ts            # Rspress 설정 (sidebar, nav, plugins)
netlify.toml                 # Netlify 배포 설정
```

`readme-docs-plugin`이 손으로 쓴 루트 `README.md`를 `/api`(및 `/ko/api`) 라우트에 렌더링합니다.

## 전체 데이터 흐름

```
도구 정의 (src/tools/*.ts)
  │
  ├──→ src/index.ts        ─→ tsup build ─→ dist/index.js   (라이브러리)
  ├──→ src/server.ts       ─→ tsup build ─→ dist/server.js  (MCP 서버)
  └──→ src/cli.ts          ─→ tsup build ─→ dist/cli.js     (CLI)

문서는 도구에서 생성되지 않습니다. README.md와 skills/<bin>/SKILL.md는 손으로 쓰며,
src/tools/*.ts를 고칠 때 함께 고칩니다.
```

**tsconfig path alias**: `@/*` → `./src/*` (루트 `tsconfig.json`, `rstest.config.ts`가 동일 별칭을 미러링)

## 아키텍처 다이어그램

### 모듈 및 의존 구조

```mermaid
graph TD
    subgraph Repo["mcp-kit (pnpm 단일 저장소)"]
        Common["src/common — @/common (공유 키트, SSOT)<br/>tool.ts · server.ts · cli.ts"]
        Agent["src/common/agent — @/common/agent<br/>llm · log · runner (테스트 전용)"]
        Exchange["src/exchange<br/>네이버 / 구글 / 다음 스크레이퍼"]
        Tmdb["src/tmdb<br/>TMDB v3 REST 클라이언트"]
        System["src/system<br/>systeminformation 수집기"]
        Slack["src/slack<br/>Slack Web API 클라이언트 · 재료 수집"]
        Tools["src/tools<br/>exchange_rates · exchange_rate<br/>movies_now_playing · movies_upcoming · movie_recommendations<br/>system_battery · system_memory · system_cpu · system_disk · system_info<br/>slack_send_message · slack_reply_thread · slack_add_reaction<br/>slack_list_channels · slack_get_channel_history · slack_get_thread · slack_search_messages · slack_get_user_info<br/>slack_summarize_channel · slack_summarize_thread · slack_daily_report<br/>slack_extract_action_items · slack_find_decisions · slack_find_unanswered · slack_project_status"]
        Entries["src/index.ts · server.ts · cli.ts"]
        Site["docs + rspress.config.ts<br/>Rspress 문서 사이트"]
    end

    Common --> Tools
    Exchange --> Tools
    Tmdb --> Tools
    System --> Tools
    Slack --> Tools
    Tools --> Entries
    Agent -.->|"agent.test.ts에서만 사용<br/>(dist에 미포함)"| Entries
    Entries -.->|"README → /api 페이지"| Site
```

> `src/common`은 별도 패키지로 배포되지 않고 빌드 시 번들에 인라인됩니다.

### 소스 내부 구조

```mermaid
graph LR
    subgraph pkg["src"]
        Tools["tools/*.ts<br/>toolDef({ name, description,<br/>inputSchema (zod), handler })"]
        Idx["tools/index.ts<br/>(도구 집계)"]
        SrvE["server.ts → createMcpServer"]
        CliE["cli.ts → runCli"]
        IndexE["index.ts<br/>(라이브러리 진입점)"]
    end

    Tools --> Idx
    Idx --> SrvE
    Idx --> CliE
    Idx --> IndexE

    SrvE -->|StdioServerTransport| MCP["MCP 클라이언트 (AI 에이전트)"]
    CliE -->|"argv → zod 검증"| Term["터미널 stdout"]
    IndexE -->|import| Lib["라이브러리 소비자"]
```

하나의 `tools` 정의가 세 가지로 소비됩니다: MCP 서버(stdio), CLI 실행기, 라이브러리 진입점. 문서는 네 번째 소비처이고 손으로 씁니다.

### 빌드 흐름

```mermaid
flowchart TD
    A["pnpm dev / build"] --> B["tsup (tsup.config.ts)"]
    B --> C["dist/index.js · server.js · cli.js<br/>(shebang 추가, 빈 청크 정리)"]
    C --> D["README.md / SKILL.md<br/>(손으로 쓰며 빌드가 건드리지 않음)"]
```

### 릴리스 파이프라인 (.github/workflows/release.yml)

```mermaid
flowchart LR
    Push["push → main"] --> RP["release-please<br/>버전 PR / 릴리스"]
    RP --> Pub{"releases_created?"}
    Pub -->|true| Build["pnpm build"]
    Build --> Npm["pnpm publish (npm)"]
    Npm --> Asset["릴리스에 SKILL.md 업로드"]
    Asset --> Docs["docs:build → Netlify 배포"]
    Pub -->|false| End["종료"]
```

## 관심사 분리 원칙

1. **도구 정의는 `src/tools/`** 에서 담당 — MCP에 노출할 인터페이스는 여기에만 위치
2. **도메인 로직은 `src/exchange/`, `src/tmdb/`, `src/system/`, `src/slack/`** 에서 담당 — 스크레이핑·파싱·타임아웃 처리
3. **MCP 서버/CLI 공통 로직은 `src/common/kit/`** 에서 담당 — 서버 생성, CLI 파싱, 에러 처리 등
4. **`src/server.ts`** 는 도구 객체를 `createMcpServer()`에 전달하는 역할만 수행 (매우 얇은 레이어)
5. **`src/cli.ts`** 는 도구 객체를 `runCli()`에 전달하는 역할만 수행 (매우 얇은 레이어)

## 신규 기능 추가 위치

- **새 도구 추가**: `src/tools/` 하위에 파일 추가 (또는 기존 파일에 추가) 후 `src/tools/index.ts`에 집계
- **새 포털/통화 추가**: `src/exchange/providers/`에 스크레이퍼 추가, `src/exchange/types.ts`에 상수 추가
- **새 TMDB 엔드포인트 추가**: `src/tmdb/movies.ts`에 호출 추가, `src/tmdb/types.ts`에 응답 타입 추가
- **새 기계 상태 항목 추가**: `src/system/types.ts`의 `SECTIONS`에 항목 이름, `src/system/normalize.ts`에 정리 함수, `src/system/collect.ts`에 읽기 함수 추가
- **새 Slack 메서드 추가**: 해당 `src/slack/*.ts`에서 `slackGet()` / `slackPost()`로 호출하고, 응답 타입은 `src/slack/types.ts`에, 노출은 해당 `src/tools/slack*.ts`에 추가
- **공통 기능 추가**: `src/common/kit/`에 모듈 추가
- **빌드 설정 변경**: 루트 `tsup.config.ts` 수정
