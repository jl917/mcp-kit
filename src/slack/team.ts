import { resolveAuth, slackGet } from './client';
import { DEFAULT_TIMEOUT_MS, type SlackAuth, type SlackEnvelope, type TokenKind } from './types';

interface AuthTestResponse extends SlackEnvelope {
  url?: string;
  team?: string;
  user?: string;
  user_id?: string;
  team_id?: string;
  bot_id?: string;
}

/** 토큰이 누구인지. `auth.test`가 알려 주는 값입니다. */
export interface AuthInfo {
  /** 토큰 주체의 사용자 id. 미응답 탐색에서 "나"를 가리는 데 씁니다. */
  userId: string;
  userName: string;
  teamId: string;
  teamName: string;
  /** 워크스페이스 주소. 메시지 고유 주소를 만드는 데 씁니다. */
  teamUrl: string;
}

/** 토큰 종류별 캐시. 봇과 사용자 토큰은 서로 다른 주체입니다. */
const authCache = new Map<TokenKind, AuthInfo>();

/** 캐시를 비웁니다. */
export function clearAuthCache(): void {
  authCache.clear();
}

/**
 * 토큰이 누구인지 확인합니다. 두 번째 호출부터는 캐시를 씁니다.
 *
 * `auth.test`는 어떤 토큰으로도 부를 수 있어 자격 증명이 살아 있는지 확인하는
 * 자리로도 씁니다.
 */
export async function fetchAuthInfo(
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  auth: SlackAuth = resolveAuth(),
  prefer: TokenKind = 'bot',
): Promise<AuthInfo> {
  const cached = authCache.get(prefer);
  if (cached) return cached;

  const body = await slackGet<AuthTestResponse>('auth.test', {}, timeoutMs, auth, prefer);
  const info: AuthInfo = {
    userId: body.user_id ?? '',
    userName: body.user ?? '',
    teamId: body.team_id ?? '',
    teamName: body.team ?? '',
    teamUrl: body.url ?? '',
  };

  authCache.set(prefer, info);
  return info;
}

/**
 * 메시지의 고유 주소를 만듭니다.
 *
 * Slack의 영구 링크는 `<워크스페이스>/archives/<채널>/p<점을 뺀 ts>` 형태입니다.
 * `chat.getPermalink`를 메시지마다 부르면 요청이 그만큼 늘어나므로, 주소만
 * 한 번 받아 두고 직접 조립합니다.
 *
 * @returns 워크스페이스 주소를 모르면 `null`
 */
export function buildPermalink(teamUrl: string, channelId: string, ts: string): string | null {
  if (!teamUrl) return null;
  return `${teamUrl.replace(/\/$/, '')}/archives/${channelId}/p${ts.replace('.', '')}`;
}
