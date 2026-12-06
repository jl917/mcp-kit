---
name: mcp-kit-cli
description: Use this skill to fetch KRW exchange rates, TMDB movie listings, local system metrics, and Slack workspace activity via the mcp-kit CLI. Scrapes Naver, Google, and Daum with Playwright for USD, CNY, JPY, and EUR rates, reads now playing, upcoming, and recommended movies from the TMDB v3 API, reports battery, memory, CPU, and disk usage of the machine it runs on, and reads, posts, and collects Slack channel and thread activity through the Slack Web API.
---

# mcp-kit-cli

```sh
mcp-kit-cli <toolName> [...args]
```

## Argument Rules

- 인자는 자리로 받습니다. 각 도구 표에 적힌 순서대로 넘깁니다.
- 뒤쪽 인자는 그냥 생략할 수 있습니다. 중간 인자만 비우려면 그 자리에 `null`을 넘깁니다.
- 숫자는 그대로 넘깁니다 (예: `500`).
- 배열은 JSON으로 넘기고 Unix 셸에서는 작은따옴표로 감쌉니다 (예: `'["cpu","memory"]'`).
- 스키마에는 기본값이 없습니다. 값을 비우면(생략하거나 `null`) 아래 표의 "null이면" 열에
  적힌 값이 적용됩니다. OpenAI 함수 호출 가이드가 `default`와 범위 키워드를 받지 않아
  스키마에서 빼고 여기에 적었습니다.
- 범위를 벗어난 값은 거절되지 않고 범위로 끊깁니다.

## Skills

### exchangeRatesTool

네이버·구글·다음에서 미국(USD)·중국(CNY)·일본(JPY)·유로(EUR)의 원화 환율을 가져와 JSON으로 반환합니다. 통화 하나의 시세는 `{ currency, base: "KRW", rate, quotedRate, quotedUnit, raw, provider, url, fetchedAt }` 형태이고, `rate`는 1 통화 단위당 원화로 정규화된 값입니다. 읽지 못한 통화는 `null`, 포털 자체를 열지 못하면 그 포털 전체가 `null`입니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `providers` | `("naver" \| "google" \| "daum")[] \| null` | 세 포털 전부 | 조회할 포털 목록 |
| `currencies` | `("USD" \| "CNY" \| "JPY" \| "EUR")[] \| null` | 네 통화 전부 | 조회할 통화 목록 |
| `timeoutMs` | `number \| null` | `20000` | 페이지 이동·요소 대기 하나에 허용할 시간(ms) |

### exchangeRateTool

포털 한 곳에서 통화 하나의 원화 환율을 가져옵니다. 읽지 못하면 `null`을 반환합니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `provider` | `"naver" \| "google" \| "daum"` | (null 불가) | 조회할 포털 |
| `currency` | `"USD" \| "CNY" \| "JPY" \| "EUR"` | (null 불가) | 조회할 통화 |
| `timeoutMs` | `number \| null` | `20000` | 페이지 이동·요소 대기 하나에 허용할 시간(ms) |

### nowPlayingMoviesTool

TMDB에서 현재 상영 중인 영화 목록을 가져와 JSON으로 반환합니다. 영화 하나는 `{ id, title, originalTitle, releaseDate, overview, genres, voteAverage, voteCount, popularity, posterUrl, tmdbUrl }` 형태입니다. `dates`에 집계 기간이 함께 담깁니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `language` | `string \| null` | `ko-KR` | 응답 언어 (ISO 639-1 + ISO 3166-1) |
| `region` | `string \| null` | `KR` | 개봉 기준 지역 (ISO 3166-1). 빈 문자열이면 지역을 지정하지 않음 |
| `page` | `number \| null` | `1` | 조회할 페이지 번호 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### upcomingMoviesTool

TMDB에서 개봉 예정 영화 목록을 가져와 JSON으로 반환합니다. `dates`에 집계 기간이 함께 담깁니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `language` | `string \| null` | `ko-KR` | 응답 언어 (ISO 639-1 + ISO 3166-1) |
| `region` | `string \| null` | `KR` | 개봉 기준 지역 (ISO 3166-1). 빈 문자열이면 지역을 지정하지 않음 |
| `page` | `number \| null` | `1` | 조회할 페이지 번호 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### movieRecommendationsTool

TMDB에서 추천 영화 목록을 가져와 JSON으로 반환합니다. 기준 영화를 주면 그 영화 기반 추천(`kind: "similar"`)을, 주지 않으면 이미 개봉한 인기작(`kind: "discover"`)을 돌려줍니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `title` | `string \| null` | 기준 없이 추천 | 기준 영화 제목. 검색해서 첫 결과를 기준으로 삼음 |
| `movieId` | `number \| null` | `title`을 봄 | 기준 영화의 TMDB id. `title`보다 우선함 |
| `genre` | `string \| null` | 장르 필터 없음 | 기준 영화 없이 추천할 때만 적용할 장르 이름 또는 id (예: 액션, 28) |
| `language` | `string \| null` | `ko-KR` | 응답 언어 (ISO 639-1 + ISO 3166-1) |
| `region` | `string \| null` | `KR` | 개봉 기준 지역 (ISO 3166-1) |
| `page` | `number \| null` | `1` | 조회할 페이지 번호 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### systemBatteryTool

배터리 잔량과 전원 상태를 JSON으로 반환합니다. `{ percent, isCharging, powerSource, timeRemainingMin, cycleCount, healthPercent, type, model }` 형태이고, 배터리가 없는 기계면 `null`입니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `timeoutMs` | `number \| null` | `5000` | 항목 하나를 읽는 데 허용할 시간(ms) |

### systemMemoryTool

물리 메모리와 스왑 사용량을 JSON으로 반환합니다. `{ totalBytes, usedBytes, availableBytes, usedPercent, cachedBytes, swap }` 형태이고, `usedBytes`는 캐시를 뺀 실제 사용량입니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `timeoutMs` | `number \| null` | `5000` | 항목 하나를 읽는 데 허용할 시간(ms) |

### systemCpuTool

표본 구간 동안의 CPU 사용률을 JSON으로 반환합니다. `{ usagePercent, userPercent, systemPercent, cores, perCorePercent, loadAveragePerCore, sampleMs }` 형태이고, 코어별 사용률이 `perCorePercent`에 담깁니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `sampleMs` | `number \| null` | `300` | CPU 사용률을 재는 표본 구간(ms). `200`~`5000` 밖의 값은 그 범위로 끊음 |
| `timeoutMs` | `number \| null` | `5000` | 항목 하나를 읽는 데 허용할 시간(ms) |

### systemDiskTool

파일 시스템 용량을 JSON 배열로 반환합니다. 항목 하나는 `{ mount, fs, type, totalBytes, usedBytes, availableBytes, usedPercent }` 형태이고, 기본은 용량 질문에 답하는 볼륨 하나입니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `allDisks` | `boolean \| null` | `false` | `true`면 마운트된 파일 시스템 전부, `false`면 기본 디스크 하나만 |
| `timeoutMs` | `number \| null` | `5000` | 항목 하나를 읽는 데 허용할 시간(ms) |

### systemInfoTool

배터리·메모리·CPU·디스크 가운데 요청한 항목을 한 번에 읽어 JSON으로 반환합니다. `{ collectedAt, battery, memory, cpu, disks, errors }` 형태이고, 요청하지 않은 항목은 필드째 빠집니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `sections` | `("battery" \| "memory" \| "cpu" \| "disk")[] \| null` | 네 항목 전부 | 읽을 항목 목록 |
| `sampleMs` | `number \| null` | `300` | CPU 사용률을 재는 표본 구간(ms). `200`~`5000` 밖의 값은 그 범위로 끊음 |
| `allDisks` | `boolean \| null` | `false` | `true`면 마운트된 파일 시스템 전부 |
| `timeoutMs` | `number \| null` | `5000` | 항목 하나를 읽는 데 허용할 시간(ms) |

### slackSendMessageTool

채널이나 사람에게 메시지를 보내고 `{ channelId, kind, ts, permalink }`를 JSON으로 반환합니다. `kind`는 채널로 보냈으면 `"channel"`, 1:1 대화로 보냈으면 `"user"`입니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `target` | `string` | (null 불가) | 채널(`dev`, `#dev`, `C0123ABCD`) 또는 사람(`@jane`, `U0123ABCD`) |
| `text` | `string` | (null 불가) | 본문. 비어 있으면 Slack을 부르지 않고 실패 |
| `threadTs` | `string \| null` | 새 메시지로 보냄 | 주면 그 스레드의 답글로 달림 |
| `replyBroadcast` | `boolean \| null` | `false` | 스레드 답글을 채널에도 보임. `threadTs`가 있을 때만 적용 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### slackReplyThreadTool

스레드에 답글을 달고 `{ channelId, kind, ts, permalink }`를 JSON으로 반환합니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `channel` | `string` | (null 불가) | 대상 채널 |
| `threadTs` | `string` | (null 불가) | 스레드 부모 메시지의 `ts` |
| `text` | `string` | (null 불가) | 본문 |
| `replyBroadcast` | `boolean \| null` | `false` | 답글을 채널에도 보임 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### slackAddReactionTool

메시지에 이모지 리액션을 추가하고 `{ channelId, ts, reaction }`을 JSON으로 반환합니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `channel` | `string` | (null 불가) | 대상 채널 |
| `ts` | `string` | (null 불가) | 리액션을 달 메시지의 `ts` |
| `name` | `string` | (null 불가) | 이모지 이름. `:thumbsup:`처럼 콜론이 붙어 오면 떼어 냄 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### slackListChannelsTool

토큰이 볼 수 있는 대화 목록을 `{ channelCount, channels }`로 반환합니다. 대화 하나는 `{ id, name, isPrivate, isArchived, isMember, memberCount, topic, purpose }` 형태입니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `types` | `string \| null` | `public_channel,private_channel` | `public_channel`, `private_channel`, `mpim`, `im`을 쉼표로 이은 값 |
| `limit` | `number \| null` | `1000` | 가져올 채널 수. 상한도 `1000` |
| `includeArchived` | `boolean \| null` | 제외 | 보관된 채널도 포함 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### slackGetChannelHistoryTool

채널의 기간 내 대화를 오래된 순으로 `{ channel, channelId, window, messageCount, hasMore, messages }`로 반환합니다. 메시지 하나는 `{ ts, time, user, text, threadTs?, replyCount?, reactions?, files?, permalink? }` 형태이고 값이 없는 항목은 빠집니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `channel` | `string` | (null 불가) | 대상 채널 |
| `limit` | `number \| null` | `100` | 가져올 메시지 수. `1000`을 넘으면 `1000`으로 끊음 |
| `since` | `string \| null` | `hours`만큼 되돌아감 | 시작 시각. ISO 8601 (`2026-12-06`, `2026-12-06T09:00:00Z`) |
| `until` | `string \| null` | 현재까지 | 끝 시각. ISO 8601 |
| `hours` | `number \| null` | `24` | `since` 없이 되돌아볼 시간 |
| `includeSystem` | `boolean \| null` | 제외 | 참여·퇴장 같은 시스템 메시지 포함 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### slackGetThreadTool

스레드의 부모와 답글 전체를 `{ channel, channelId, parentTs, messageCount, participants, parent, replies }`로 반환합니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `channel` | `string` | (null 불가) | 대상 채널 |
| `ts` | `string` | (null 불가) | 스레드 부모의 `ts`. 답글의 `ts`를 줘도 같은 스레드를 돌려줌 |
| `limit` | `number \| null` | `1000` | 가져올 메시지 수 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### slackSearchMessagesTool

워크스페이스 메시지를 검색해 `{ query, total, page, pageCount, matches }`를 반환합니다. 결과 하나에는 `channelId`와 `channelName`이 함께 담깁니다. **사용자 토큰만 받습니다.**

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `query` | `string` | (null 불가) | 검색어. `in:#dev`, `from:@jane`, `after:2026-12-01`, 따옴표 구문을 그대로 받음 |
| `count` | `number \| null` | `20` | 가져올 결과 수. `100`을 넘으면 `100`으로 끊음 |
| `page` | `number \| null` | `1` | 1부터 세는 쪽 번호 |
| `sort` | `"score" \| "timestamp" \| null` | `score` | `score`는 관련도순, `timestamp`는 최신순 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### slackGetUserInfoTool

사용자 정보를 `{ id, name, realName, title, statusText, isBot, isDeleted, timezone }`으로 반환합니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `user` | `string` | (null 불가) | id(`U0123ABCD`)면 바로 읽고, 이름(`@jane`, `jane`)이면 구성원 목록에서 찾음 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### slackSummarizeChannelTool

채널 요약에 쓸 대화와 통계를 `{ channel, channelId, window, messageCount, threadCount, hasMore, participants, messages }`로 반환합니다. **요약문은 이 도구를 호출한 쪽에서 씁니다.**

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `channel` | `string` | (null 불가) | 요약할 채널 |
| `limit` | `number \| null` | `100` | 가져올 메시지 수. 상한 `1000` |
| `since` | `string \| null` | `hours`만큼 되돌아감 | 시작 시각 |
| `until` | `string \| null` | 현재까지 | 끝 시각 |
| `hours` | `number \| null` | `24` | 되돌아볼 시간 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### slackSummarizeThreadTool

스레드 요약에 쓸 대화 전체를 `slackGetThreadTool`과 같은 형태로 반환합니다. **요약문은 호출한 쪽에서 씁니다.**

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `channel` | `string` | (null 불가) | 대상 채널 |
| `ts` | `string` | (null 불가) | 스레드 부모의 `ts` |
| `limit` | `number \| null` | `1000` | 가져올 메시지 수 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### slackDailyReportTool

여러 채널의 기간 내 활동을 `{ window, requestedChannels, messageCount, failures, byPerson, channels }`로 반환합니다. 읽지 못한 채널은 `failures`에 이유와 함께 담기고 나머지는 그대로 돌아옵니다. **보고서 문장은 호출한 쪽에서 씁니다.**

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `channels` | `string` | (null 불가) | 채널을 쉼표로 이은 값 (`dev,design,C0123ABCD`) |
| `limit` | `number \| null` | `100` | 채널 하나당 가져올 메시지 수 |
| `since` | `string \| null` | `hours`만큼 되돌아감 | 시작 시각 |
| `until` | `string \| null` | 현재까지 | 끝 시각 |
| `hours` | `number \| null` | `24` | 되돌아볼 시간 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### slackExtractActionItemsTool

할 일로 읽히는 메시지를 `{ scope, channel, channelId, window, messageCount, participants, keywords, candidateCount, candidates }`로 반환합니다. 후보 하나에는 걸린 낱말(`matchedKeywords`)과 멘션된 담당자 후보(`mentionedUsers`)가 붙습니다. **무엇이 실제 할 일인지는 호출한 쪽에서 정합니다.**

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `channel` | `string` | (null 불가) | 대상 채널 |
| `threadTs` | `string \| null` | 채널 전체를 봄 | 주면 그 스레드만 보고 `window`가 `null` |
| `limit` | `number \| null` | `100` | 가져올 메시지 수 |
| `since` | `string \| null` | `hours`만큼 되돌아감 | 시작 시각 |
| `until` | `string \| null` | 현재까지 | 끝 시각 |
| `hours` | `number \| null` | `24` | 되돌아볼 시간 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### slackFindDecisionsTool

의사결정으로 읽히는 메시지를 모읍니다. 인자와 반환 형태는 `slackExtractActionItemsTool`과 같고 낱말 묶음만 다릅니다 (`결정`, `확정`, `하기로`, `승인`, `decided`, `agreed` 등).

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `channel` | `string` | (null 불가) | 대상 채널 |
| `threadTs` | `string \| null` | 채널 전체를 봄 | 주면 그 스레드만 봄 |
| `limit` | `number \| null` | `100` | 가져올 메시지 수 |
| `since` | `string \| null` | `hours`만큼 되돌아감 | 시작 시각 |
| `until` | `string \| null` | 현재까지 | 끝 시각 |
| `hours` | `number \| null` | `24` | 되돌아볼 시간 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

### slackFindUnansweredTool

답이 달리지 않은 질문 후보를 `{ scope, channel, channelId, window, messageCount, participants, unansweredCount, unanswered }`로 반환합니다. 후보 하나에는 `mentionedUsers`, `reactionCount`, `followUpsInChannel`이 붙습니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `channel` | `string` | (null 불가) | 대상 채널 |
| `limit` | `number \| null` | `100` | 가져올 메시지 수 |
| `since` | `string \| null` | `hours`만큼 되돌아감 | 시작 시각 |
| `until` | `string \| null` | 현재까지 | 끝 시각 |
| `hours` | `number \| null` | `24` | 되돌아볼 시간 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |
| `mentioning` | `string \| null` | 전체 | 이 사람을 멘션한 질문만 고름 (`@jane`, `jane`) |
| `ignoreReactions` | `boolean \| null` | 리액션을 응답으로 봄 | `true`면 리액션이 달린 질문도 미응답으로 봄 |
| `followUpMinutes` | `number \| null` | `60` | 질문 뒤 다른 사람의 채널 발언을 몇 분까지 세어 볼지 |

### slackProjectStatusTool

대화를 스레드 단위 주제로 묶어 `{ scope, channel, channelId, window, messageCount, participants, keywords, threadCount, threads }`로 반환합니다. 주제 하나는 `{ threadTs, messageCount, participants, lastActivity, statusSignals, messages }`이고 최근 활동이 늦은 주제가 먼저 옵니다.

| arg | type | null이면 | 설명 |
|-----|------|----------|------|
| `channel` | `string` | (null 불가) | 대상 채널 |
| `threadTs` | `string \| null` | 채널 전체를 봄 | 주면 그 스레드만 봄 |
| `limit` | `number \| null` | `100` | 가져올 메시지 수 |
| `since` | `string \| null` | `hours`만큼 되돌아감 | 시작 시각 |
| `until` | `string \| null` | 현재까지 | 끝 시각 |
| `hours` | `number \| null` | `24` | 되돌아볼 시간 |
| `timeoutMs` | `number \| null` | `10000` | 요청 하나에 허용할 시간(ms) |

## Examples

```sh
mcp-kit-cli exchangeRatesTool '["naver"]' '["USD"]'
# → {"naver":{"USD":{"currency":"USD","base":"KRW","rate":1358.7,...},"CNY":null,"JPY":null,"EUR":null},"google":null,"daum":null}

mcp-kit-cli exchangeRateTool daum JPY
# → {"currency":"JPY","base":"KRW","rate":8.723,"quotedRate":872.3,"quotedUnit":100,...}

mcp-kit-cli nowPlayingMoviesTool ko-KR KR
# → {"kind":"now_playing","language":"ko-KR","region":"KR","page":1,...}

mcp-kit-cli upcomingMoviesTool ko-KR KR
# → {"kind":"upcoming","language":"ko-KR","region":"KR","page":1,...}

mcp-kit-cli movieRecommendationsTool "인터스텔라"
# → {"kind":"similar","basedOn":{"id":157336,"title":"인터스텔라"},...}

mcp-kit-cli movieRecommendationsTool null null "액션"
# → {"kind":"discover","basedOn":null,"page":1,...}

mcp-kit-cli systemBatteryTool
# → {"percent":100,"isCharging":false,"powerSource":"battery","timeRemainingMin":555,...}

mcp-kit-cli systemMemoryTool
# → {"totalBytes":34359738368,"usedBytes":24105795584,"usedPercent":70.2,...}

mcp-kit-cli systemCpuTool 500
# → {"usagePercent":28.5,"userPercent":18.9,"cores":10,"sampleMs":500,...}

mcp-kit-cli systemDiskTool
# → [{"mount":"/System/Volumes/Data","totalBytes":994662584320,"availableBytes":442990383104,"usedPercent":53.8,...}]

mcp-kit-cli systemDiskTool true
# → [{"mount":"/",...},{"mount":"/Volumes/Backup",...}]

mcp-kit-cli systemInfoTool '["cpu","memory"]'
# → {"collectedAt":"2026-09-25T01:15:00.000Z","memory":{...},"cpu":{...}}

mcp-kit-cli systemDiskTool null 3000
# → allDisks는 기본값, timeoutMs만 3000

mcp-kit-cli slackSendMessageTool '#dev' '배포 시작합니다'
# → {"channelId":"C0123ABCD","kind":"channel","ts":"1796534600.000100","permalink":"https://team.slack.com/archives/C0123ABCD/p1796534600000100"}

mcp-kit-cli slackSendMessageTool '@jane' '확인 부탁해요'
# → {"channelId":"D0123ABCD","kind":"user",...}

mcp-kit-cli slackReplyThreadTool dev 1796530200.000300 '확인했습니다'

mcp-kit-cli slackAddReactionTool dev 1796529600.000100 thumbsup
# → {"channelId":"C0123ABCD","ts":"1796529600.000100","reaction":"thumbsup"}

mcp-kit-cli slackListChannelsTool
# → {"channelCount":2,"channels":[{"id":"C0123ABCD","name":"dev","isPrivate":false,...}]}

mcp-kit-cli slackGetChannelHistoryTool dev 50 null null 6
# → {"channelId":"C0123ABCD","window":{"since":"2026-12-05T22:00:00.000Z","until":null},"messageCount":12,...}

mcp-kit-cli slackGetThreadTool dev 1796530200.000300
# → {"parentTs":"1796530200.000300","messageCount":5,"participants":["jane","bob"],...}

mcp-kit-cli slackSearchMessagesTool 'in:#dev 배포' 10
# → {"total":37,"page":1,"pageCount":4,"matches":[{"channelName":"dev","user":"bob",...}]}

mcp-kit-cli slackSummarizeChannelTool dev null null null 24
# → {"messageCount":42,"threadCount":9,"participants":[{"name":"jane","messageCount":14}],...}

mcp-kit-cli slackDailyReportTool 'dev,design'
# → {"messageCount":71,"failures":[],"byPerson":[{"name":"jane","messageCount":22,"channels":["dev","design"]}],...}

mcp-kit-cli slackExtractActionItemsTool dev
# → {"scope":"channel","candidateCount":3,"candidates":[{"user":"jane","text":"@bob 릴리스 노트 작성 부탁해요","matchedKeywords":["부탁","작성"],"mentionedUsers":["bob"]}],...}

mcp-kit-cli slackExtractActionItemsTool dev 1796530200.000300
# → scope는 "thread", window는 null

mcp-kit-cli slackFindUnansweredTool dev null null null 48 null '@jane'
# → {"unansweredCount":2,"unanswered":[{"user":"bob","text":"@jane 배포 일정 확인 가능할까요?","reactionCount":0,"followUpsInChannel":0}],...}

mcp-kit-cli slackProjectStatusTool dev null 300 null null 168
# → {"threadCount":11,"threads":[{"threadTs":"1796530200.000300","statusSignals":2,...}]}
```

## Guidelines

### 환율

- Playwright로 각 포털을 실제로 열어 읽으므로 한 번 호출에 수 초가 걸립니다.
- 처음 쓰기 전에 브라우저를 한 번 설치해야 합니다: `npx playwright install chromium`
- 읽지 못한 통화는 `null`, 포털 자체를 열지 못하면 해당 포털 전체가 `null`입니다.
- `rate`는 항상 1 통화 단위당 원화입니다. 포털이 100엔으로 고시해도 `rate`는 1엔 기준이고, 화면 값은 `quotedRate`/`quotedUnit`에 남습니다.
- 포털마다 고시 시각과 기준(매매기준율 / 시장환율)이 달라 값이 조금씩 다를 수 있습니다.
- 한 번 호출은 통화를 몇 개 넣든 45초 안에 끝납니다. 시간이 모자라 못 읽은 통화는 `null`입니다.
- `providers`나 `currencies`에 빈 배열을 넘기면 브라우저를 열지 않고 전부 `null`을 돌려줍니다.

### 영화

- `TMDB_API_KEY`(v3 API 키) 또는 `TMDB_ACCESS_TOKEN`(읽기 액세스 토큰) 중 하나가 필요합니다. 빌드에 심긴 자격 증명이 있으면 그대로 쓰고, 환경 변수를 주면 그 값이 우선입니다.
- 지역을 빼려면 `region`에 **빈 문자열**을 넘깁니다. `null`은 기본값 `KR`입니다.
- 한 페이지는 최대 20편입니다. 더 필요하면 `page`를 올려 다시 호출합니다.
- `genres`는 TMDB 장르 목록을 언어별로 한 번 받아 이름으로 바꾼 값이고, 장르 목록을 받지 못하면 빈 배열입니다.
- `dates`는 상영 중·개봉 예정 목록에만 있고 나머지는 `null`입니다.
- 인증 실패·조회 실패는 예외 대신 `Error: ...` 한 줄로 돌아옵니다.
- `title`과 `movieId`를 모두 비우면 기준 없이 이미 개봉한 인기작을 돌려줍니다.
- `genre`는 기준 영화가 없을 때만 적용됩니다. 기준 영화를 주면 TMDB 추천 목록을 그대로 씁니다.

### 시스템

- 크기는 모두 바이트, 비율은 모두 퍼센트(0~100)입니다.
- 읽지 못하면 예외 대신 `Error: ...` 한 줄로 돌아옵니다.
- 항목이 하나만 필요하면 항목별 도구를, 둘 이상 필요하면 `systemInfoTool`에 `sections`를 넘겨 한 번에 받습니다.
- 배터리가 없는 기계면 `null`입니다.
- `powerSource`는 어댑터에 꽂혀 있는지, `isCharging`은 실제로 충전되고 있는지입니다. 완충 상태로 꽂아 두면 `powerSource`는 `"ac"`, `isCharging`은 `false`입니다.
- `timeRemainingMin`은 배터리로 쓰는 동안만 값이 있고 충전 중에는 `null`입니다.
- `usedBytes`는 캐시·버퍼를 뺀 값이라 운영체제 도구가 보여 주는 "사용 중"보다 작습니다. 회수 가능한 몫은 `cachedBytes`에 있습니다.
- `swap`은 스왑을 쓰지 않는 환경에서 `null`입니다.
- `usagePercent`는 표본 구간(`sampleMs`, 기본 300ms) 동안의 평균이며 순간값이 아닙니다.
- `sampleMs`를 늘리면 값이 안정되는 대신 호출이 그만큼 늦어집니다. 응답의 `sampleMs`가 실제로 잰 구간입니다.
- `loadAveragePerCore`는 부하 평균을 내지 않는 Windows에서 `null`입니다.
- 기본은 용량 질문에 답하는 볼륨 하나입니다. macOS는 사용자 데이터 볼륨(`/System/Volumes/Data`), 그 밖의 환경은 루트(`/`)를 고릅니다.
- `allDisks`를 주면 외장 디스크와 시스템 볼륨까지 나옵니다. macOS APFS는 볼륨 여러 개가 컨테이너 하나를 나눠 쓰므로 `availableBytes`가 서로 겹칩니다.
- `usedPercent`는 `df`와 같은 기준(`usedBytes / (usedBytes + availableBytes)`)이므로 `usedBytes / totalBytes`와 다를 수 있습니다.
- `sections`에 넣은 항목만 응답에 들어갑니다. 넣지 않은 항목은 필드째 빠집니다.
- 항목은 동시에 읽습니다. 네 항목을 다 물어도 CPU 하나를 물을 때와 걸리는 시간이 비슷합니다.
- 읽지 못한 항목은 `null`이 되고 이유가 `errors`에 담깁니다. `errors`에 없는 `null` 배터리는 배터리가 없는 기계입니다.

### 슬랙

- `SLACK_BOT_TOKEN`(봇 토큰 `xoxb-`) 또는 `SLACK_USER_TOKEN`(사용자 토큰 `xoxp-`) 중 하나가 필요합니다. 기본은 봇 토큰이고, TMDB와 달리 빌드에 심지 않으므로 반드시 환경 변수로 줍니다.
- `slackSearchMessagesTool`은 **사용자 토큰만** 받습니다. 봇 토큰으로 부르면 `not_allowed_token_type`이 돌아옵니다.
- 앱을 채널에 초대하지 않으면 `not_in_channel`이 돌아옵니다. 읽으려는 채널마다 초대합니다.
- 스코프가 모자라면 `missing_scope`가 돌아옵니다. 읽기는 `channels:history`·`groups:history`, 쓰기는 `chat:write`, 리액션은 `reactions:write`, 이름 표시는 `users:read`가 필요합니다.
- 채널은 이름(`dev`, `#dev`)이나 id(`C0123ABCD`)로 지정합니다. 사람은 표시 이름(`@jane`)이나 id(`U0123ABCD`)로 지정하고, 1:1 전송은 대화를 먼저 열어 `D...` 채널로 보냅니다.
- 이름으로 지정하면 채널 목록이나 구성원 목록을 한 번 더 받아야 하므로 id보다 느립니다. 반복해서 호출하는 자리에서는 id를 씁니다.
- 기간은 `since`가 있으면 그것을, 없으면 `hours`(기본 24)만큼 되돌아봅니다. `2026-12-06`처럼 날짜만 주면 실행 환경의 지역 시간대 자정으로 읽습니다.
- `ts`는 Slack의 메시지 식별자(`1796529600.001200`)입니다. 스레드를 가리킬 때는 부모 메시지의 `ts`를 씁니다.
- 본문의 멘션과 링크는 사람이 읽는 형태로 바뀝니다. `<@U123>`은 `@jane`, `<#C1|dev>`는 `#dev`, `<https://x|라벨>`은 `라벨 (https://x)`입니다. 이름을 찾지 못한 id는 `@U123`으로 남습니다.
- 참여·퇴장 같은 시스템 메시지는 기본적으로 빠집니다. 필요하면 `includeSystem`에 `true`를 넘깁니다.
- 호출 제한에 걸리면 `Error: Slack rate limited <method> — retry after <초>s`가 돌아옵니다. 그 초만큼 기다린 뒤 다시 부릅니다.
- 요약·보고서 도구(`slackSummarizeChannelTool`, `slackSummarizeThreadTool`, `slackDailyReportTool`)는 **문장을 쓰지 않습니다.** 대화와 통계를 돌려주므로 요약문은 이 결과를 받은 쪽에서 씁니다.
- 추출 도구(`slackExtractActionItemsTool`, `slackFindDecisionsTool`, `slackProjectStatusTool`)는 낱말이 걸린 메시지를 후보로 올립니다. 걸린 낱말이 `matchedKeywords`에, 쓰인 묶음 전체가 `keywords`에 담기므로 잘못 걸린 후보는 버리고 판단합니다.
- `slackFindUnansweredTool`의 질문 판정도 추정입니다. 물음표가 있거나, 한국어 의문 어미(`나요`, `까요`, `인가요`, `가능할까요` 등)로 끝나거나, 영어 의문사로 시작하면 질문으로 봅니다.
- `followUpsInChannel`이 0이 아니면 스레드가 아니라 채널에서 이미 답했을 수 있습니다. 그 발언을 함께 보고 판단합니다.
- `slackDailyReportTool`은 읽지 못한 채널 하나 때문에 전체를 실패시키지 않습니다. 그 채널은 `failures`에 담기고 나머지는 그대로 돌아오며, 모든 채널이 실패하면 `Error: every channel failed — ...`입니다.
- 메시지를 보내는 도구는 되돌릴 수 없습니다. `target`과 `threadTs`를 확인한 뒤 부릅니다.
