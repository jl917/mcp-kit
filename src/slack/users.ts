import { resolveAuth, slackGet } from './client';
import { displayName, toUserSummary } from './normalize';
import {
  DEFAULT_TIMEOUT_MS,
  type SlackAuth,
  type SlackEnvelope,
  type SlackRawUser,
  type UserSummary,
} from './types';

/**
 * 사용자 id → 사용자 캐시.
 *
 * 한 번 요약하는 동안 같은 사람이 수십 번 말하므로, 캐시가 없으면 `users.info`를
 * 그만큼 다시 부릅니다. 프로세스가 사는 동안만 유지하며 `clearUserCache()`로
 * 비웁니다 — stdio MCP 서버는 세션마다 새로 떠서 오래 묵지 않습니다.
 */
const userCache = new Map<string, SlackRawUser>();

/** 워크스페이스 구성원 목록 캐시. 이름으로 찾을 때만 채웁니다. */
let directoryCache: SlackRawUser[] | null = null;

/** 캐시를 비웁니다. 테스트가 서로 영향을 주지 않게 하려면 필요합니다. */
export function clearUserCache(): void {
  userCache.clear();
  directoryCache = null;
}

/** 한 번에 보낼 `users.info` 요청 수. 호출 제한에 걸리지 않을 만큼만 겹칩니다. */
const USER_FETCH_CONCURRENCY = 8;

interface UserResponse extends SlackEnvelope {
  user?: SlackRawUser;
}

interface UserListResponse extends SlackEnvelope {
  members?: SlackRawUser[];
}

/**
 * 사용자 한 명을 읽습니다. 캐시에 있으면 요청하지 않습니다.
 *
 * @throws Slack이 거절한 경우 (`user_not_found` 등)
 */
export async function fetchUser(
  userId: string,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  auth: SlackAuth = resolveAuth(),
): Promise<SlackRawUser> {
  const cached = userCache.get(userId);
  if (cached) return cached;

  const body = await slackGet<UserResponse>('users.info', { user: userId }, timeoutMs, auth);
  const user = body.user ?? { id: userId };
  userCache.set(userId, user);
  return user;
}

/**
 * 사용자 id들을 표시 이름으로 바꿉니다.
 *
 * 읽지 못한 id는 결과에서 빠집니다. 이름을 못 찾은 것 때문에 요약 전체가 실패하면
 * 안 되고, `toMessageRecord()`가 빠진 id를 그대로 본문에 남기기 때문입니다.
 */
export async function resolveUserNames(
  userIds: readonly string[],
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  auth: SlackAuth = resolveAuth(),
): Promise<Map<string, string>> {
  const unique = [...new Set(userIds.filter(Boolean))];
  const names = new Map<string, string>();

  for (let index = 0; index < unique.length; index += USER_FETCH_CONCURRENCY) {
    const batch = unique.slice(index, index + USER_FETCH_CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map((userId) => fetchUser(userId, timeoutMs, auth)),
    );

    for (const [offset, result] of settled.entries()) {
      if (result.status === 'fulfilled') {
        names.set(batch[offset], displayName(result.value));
      }
    }
  }

  return names;
}

/**
 * 워크스페이스 구성원을 모두 읽습니다. 두 번째 호출부터는 캐시를 씁니다.
 *
 * Slack에는 표시 이름으로 사람을 찾는 메서드가 없어서, 이름으로 찾으려면 목록을
 * 받아 와 맞춰 봐야 합니다.
 */
export async function fetchDirectory(
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  auth: SlackAuth = resolveAuth(),
): Promise<SlackRawUser[]> {
  if (directoryCache) return directoryCache;

  const members: SlackRawUser[] = [];
  let cursor: string | undefined;

  do {
    const body = await slackGet<UserListResponse>(
      'users.list',
      { limit: 200, cursor },
      timeoutMs,
      auth,
    );
    members.push(...(body.members ?? []));
    cursor = body.response_metadata?.next_cursor || undefined;
  } while (cursor);

  for (const member of members) {
    if (!userCache.has(member.id)) userCache.set(member.id, member);
  }

  directoryCache = members;
  return members;
}

/**
 * 표시 이름·실명·계정명 중 하나가 맞는 사용자를 찾습니다. 대소문자는 무시합니다.
 *
 * 지워진 계정은 건너뜁니다. 같은 이름이 둘 이상이면 먼저 찾은 쪽을 돌려주므로,
 * 확실히 지정해야 하는 자리에서는 사용자 id를 쓰는 편이 안전합니다.
 */
export async function findUserByName(
  name: string,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  auth: SlackAuth = resolveAuth(),
): Promise<SlackRawUser | null> {
  const needle = name.trim().replace(/^@/, '').toLowerCase();
  if (!needle) return null;

  const members = await fetchDirectory(timeoutMs, auth);

  return (
    members.find((member) => {
      if (member.deleted) return false;
      const candidates = [
        member.profile?.display_name,
        member.profile?.real_name,
        member.real_name,
        member.name,
      ];
      return candidates.some((candidate) => candidate?.trim().toLowerCase() === needle);
    }) ?? null
  );
}

/** 사용자 id를 가립니다. `W`는 Enterprise Grid 계정입니다. */
const USER_ID_PATTERN = /^[UW][A-Z0-9]{5,}$/;

/**
 * 사용자 id 또는 이름으로 사용자 정보를 읽습니다.
 *
 * id면 `users.info` 한 번으로 끝나고, 이름이면 구성원 목록에서 찾아야 하므로
 * 워크스페이스가 큰 경우 느립니다. 반복해서 쓸 자리라면 id를 쓰는 편이 빠릅니다.
 *
 * @throws 그 사람을 찾지 못한 경우
 */
export async function fetchUserSummary(
  userOrName: string,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  auth: SlackAuth = resolveAuth(),
): Promise<UserSummary> {
  const trimmed = userOrName.trim();
  if (!trimmed) throw new Error('user is empty');

  if (USER_ID_PATTERN.test(trimmed)) {
    return toUserSummary(await fetchUser(trimmed, timeoutMs, auth));
  }

  const found = await findUserByName(trimmed, timeoutMs, auth);
  if (!found) throw new Error(`Slack user not found: ${userOrName}`);
  return toUserSummary(found);
}
