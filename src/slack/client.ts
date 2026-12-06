import {
  type JsonBody,
  type QueryParams,
  type SlackAuth,
  type SlackEnvelope,
  type TokenKind,
  DEFAULT_TIMEOUT_MS,
  SLACK_BASE_URL,
  SLACK_ENV_KEYS,
} from './types';

/**
 * 환경 변수에서 자격 증명을 읽습니다. 값이 비어 있으면 없는 것으로 봅니다.
 *
 * TMDB와 달리 빌드 시점에 심는 경로를 두지 않습니다. TMDB 키는 공개용으로 발급한
 * 읽기 전용 키라 번들에 심어 배포할 수 있었지만, Slack 토큰은 워크스페이스의 대화와
 * 쓰기 권한을 함께 쥐고 있어 번들에 들어가면 그것을 받은 모든 사람이 워크스페이스에
 * 들어올 수 있습니다. 토큰은 실행 시점에만 읽습니다.
 */
export function resolveAuth(env: NodeJS.ProcessEnv = process.env): SlackAuth {
  return {
    botToken: env.SLACK_BOT_TOKEN?.trim() || undefined,
    userToken: env.SLACK_USER_TOKEN?.trim() || undefined,
  };
}

/**
 * 쓸 토큰을 고릅니다.
 *
 * `prefer`는 순서만 정합니다 — 원하는 종류가 없으면 다른 종류로 넘어갑니다. 종류를
 * 가리는 메서드에 엉뚱한 토큰이 가면 Slack이 `not_allowed_token_type`으로 되돌려
 * 주므로, 여기서 미리 막는 대신 Slack의 오류 코드를 그대로 전달합니다. 아무 토큰도
 * 없는 경우만 여기서 실패합니다.
 *
 * @throws 토큰이 하나도 없는 경우
 */
export function requireToken(auth: SlackAuth, prefer: TokenKind = 'bot'): string {
  const ordered =
    prefer === 'user' ? [auth.userToken, auth.botToken] : [auth.botToken, auth.userToken];
  const token = ordered.find((value) => value);

  if (!token) {
    throw new Error(
      `Slack credentials missing — set ${SLACK_ENV_KEYS[0]} (bot token, xoxb-) or ${SLACK_ENV_KEYS[1]} (user token, xoxp-)`,
    );
  }

  return token;
}

/** 메서드 이름과 쿼리 파라미터로 요청 주소를 만듭니다. */
export function endpointUrl(method: string, params: QueryParams = {}): string {
  const url = new URL(`${SLACK_BASE_URL}/${method}`);
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/**
 * 인증 헤더를 만듭니다.
 *
 * Slack은 본문을 JSON으로 보낼 때 charset을 함께 적지 않으면 `missing_charset`
 * 경고를 답니다. 그래서 `charset=utf-8`을 붙여 둡니다.
 */
export function authHeaders(token: string, json = false): Record<string, string> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    accept: 'application/json',
  };
  if (json) headers['content-type'] = 'application/json; charset=utf-8';
  return headers;
}

/** 본문에서 값이 `undefined`인 키를 걷어냅니다. */
function compact(body: JsonBody): JsonBody {
  return Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined));
}

/**
 * Slack 메서드를 호출하고 봉투를 열어 본문을 돌려줍니다.
 *
 * Slack은 애플리케이션 수준의 실패도 HTTP 200으로 돌려주고 `ok: false`로만
 * 알리므로, 상태 코드와 봉투를 모두 봅니다. 429는 `retry-after`(초)를 함께 주므로
 * 호출한 쪽이 얼마나 기다려야 하는지 알 수 있게 메시지에 싣습니다.
 *
 * @throws 제한 시간을 넘겼거나, 응답이 2xx가 아니거나, `ok: false`인 경우
 */
async function slackCall<T extends SlackEnvelope>(
  method: string,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new Error(`Slack request failed for ${method}: ${(err as Error).message}`);
  }

  if (response.status === 429) {
    const retryAfter = response.headers.get('retry-after') ?? 'unknown';
    throw new Error(`Slack rate limited ${method} — retry after ${retryAfter}s`);
  }

  if (!response.ok) {
    throw new Error(`Slack responded ${response.status} for ${method}: ${response.statusText}`);
  }

  let body: T;
  try {
    body = (await response.json()) as T;
  } catch {
    throw new Error(`Slack returned a non-JSON body for ${method}`);
  }

  if (!body.ok) {
    throw new Error(`Slack rejected ${method}: ${body.error ?? 'unknown_error'}`);
  }

  return body;
}

/** 읽기 메서드를 호출합니다. 파라미터는 쿼리 문자열로 갑니다. */
export async function slackGet<T extends SlackEnvelope>(
  method: string,
  params: QueryParams = {},
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  auth: SlackAuth = resolveAuth(),
  prefer: TokenKind = 'bot',
): Promise<T> {
  const token = requireToken(auth, prefer);
  return slackCall<T>(
    method,
    endpointUrl(method, params),
    {
      method: 'GET',
      headers: authHeaders(token),
    },
    timeoutMs,
  );
}

/** 쓰기 메서드를 호출합니다. 본문은 JSON으로 갑니다. */
export async function slackPost<T extends SlackEnvelope>(
  method: string,
  body: JsonBody = {},
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  auth: SlackAuth = resolveAuth(),
  prefer: TokenKind = 'bot',
): Promise<T> {
  const token = requireToken(auth, prefer);
  return slackCall<T>(
    method,
    endpointUrl(method),
    {
      method: 'POST',
      headers: authHeaders(token, true),
      body: JSON.stringify(compact(body)),
    },
    timeoutMs,
  );
}
