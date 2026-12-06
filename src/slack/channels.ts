import { resolveAuth, slackGet, slackPost } from './client';
import { clampLimit } from './query';
import { findUserByName } from './users';
import {
  DEFAULT_CHANNEL_TYPES,
  DEFAULT_TIMEOUT_MS,
  MAX_CHANNEL_LIMIT,
  type SlackAuth,
  type SlackEnvelope,
  type SlackRawChannel,
} from './types';

/** 채널 이름 → id 캐시. 이름으로 지정한 채널을 매번 다시 찾지 않게 합니다. */
const channelIdCache = new Map<string, string>();

/** 캐시를 비웁니다. */
export function clearChannelCache(): void {
  channelIdCache.clear();
}

/**
 * 이미 Slack id인 값을 가립니다.
 *
 * 채널은 `C`(공개·비공개), 레거시 비공개 그룹은 `G`, 1:1 대화는 `D`로 시작합니다.
 */
const CHANNEL_ID_PATTERN = /^[CGD][A-Z0-9]{5,}$/;

/** 사용자 id를 가립니다. `W`는 Enterprise Grid 계정입니다. */
const USER_ID_PATTERN = /^[UW][A-Z0-9]{5,}$/;

interface ChannelListResponse extends SlackEnvelope {
  channels?: SlackRawChannel[];
}

interface OpenResponse extends SlackEnvelope {
  channel?: { id?: string };
}

/** 채널 목록을 읽는 입력. */
export interface ChannelListOptions {
  /** 대화 종류를 쉼표로 이은 값. 기본값은 공개·비공개 채널입니다. */
  types?: string;
  /** 가져올 개수. 1~1000이며 기본값은 1000입니다. */
  limit?: number;
  /** 보관된 채널도 포함할지. 기본값은 제외입니다. */
  includeArchived?: boolean;
  timeoutMs?: number;
  auth?: SlackAuth;
}

/**
 * 대화 목록을 읽습니다. 커서를 따라가며 요청한 개수까지 모읍니다.
 *
 * Slack은 한 번에 최대 1000개를 주고 나머지는 커서로 넘깁니다. 요청한 개수를
 * 채우면 멈추므로, 채널이 많은 워크스페이스에서 목록 전체를 끌어오지 않습니다.
 */
export async function fetchChannels(options: ChannelListOptions = {}): Promise<SlackRawChannel[]> {
  const limit = clampLimit(options.limit, MAX_CHANNEL_LIMIT, MAX_CHANNEL_LIMIT);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const auth = options.auth ?? resolveAuth();

  const collected: SlackRawChannel[] = [];
  let cursor: string | undefined;

  do {
    const body = await slackGet<ChannelListResponse>(
      'conversations.list',
      {
        types: options.types?.trim() || DEFAULT_CHANNEL_TYPES,
        exclude_archived: !options.includeArchived,
        limit: Math.min(limit - collected.length, MAX_CHANNEL_LIMIT),
        cursor,
      },
      timeoutMs,
      auth,
    );

    collected.push(...(body.channels ?? []));
    cursor = body.response_metadata?.next_cursor || undefined;
  } while (cursor && collected.length < limit);

  return collected.slice(0, limit);
}

/**
 * 채널 이름이나 id를 채널 id로 바꿉니다.
 *
 * 이미 id면 그대로 돌려줍니다. 이름이면 `#`을 떼고 목록에서 찾습니다. 보관된
 * 채널도 찾는 범위에 넣습니다 — 지난 대화를 요약하려는 경우가 있습니다.
 *
 * @throws 그 이름의 채널이 없는 경우
 */
export async function resolveChannelId(
  channel: string,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  auth: SlackAuth = resolveAuth(),
): Promise<string> {
  const trimmed = channel.trim();
  if (!trimmed) throw new Error('channel is empty');
  if (CHANNEL_ID_PATTERN.test(trimmed)) return trimmed;

  const needle = trimmed.replace(/^#/, '').toLowerCase();
  const cached = channelIdCache.get(needle);
  if (cached) return cached;

  const channels = await fetchChannels({
    types: 'public_channel,private_channel',
    includeArchived: true,
    timeoutMs,
    auth,
  });
  const found = channels.find((candidate) => candidate.name?.toLowerCase() === needle);

  if (!found) {
    throw new Error(
      `Slack channel not found: ${channel} — the token must be in the channel for it to be listed`,
    );
  }

  channelIdCache.set(needle, found.id);
  return found.id;
}

/** 메시지를 보낼 대상. 1:1 대화면 `kind`가 `user`입니다. */
export interface MessageTarget {
  channelId: string;
  kind: 'channel' | 'user';
  /** 1:1 대화일 때 상대의 사용자 id. 채널이면 `null` */
  userId: string | null;
}

/**
 * 메시지를 보낼 대상을 채널 id로 바꿉니다.
 *
 * 채널(`#dev`, `C123`)이면 그 채널을, 사람(`@jane`, `U123`)이면 `conversations.open`
 * 으로 1:1 대화를 열어 그 id를 돌려줍니다. 사용자 id를 `chat.postMessage`의
 * `channel`에 바로 넣어도 Slack이 받아 주지만, 대화를 먼저 열면 돌려받은 `D` id가
 * 응답에 남아 어디로 보냈는지 분명해집니다.
 *
 * @throws 채널도 사용자도 찾지 못한 경우
 */
export async function resolveTarget(
  target: string,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  auth: SlackAuth = resolveAuth(),
): Promise<MessageTarget> {
  const trimmed = target.trim();
  if (!trimmed) throw new Error('target is empty');

  if (CHANNEL_ID_PATTERN.test(trimmed)) {
    return { channelId: trimmed, kind: trimmed.startsWith('D') ? 'user' : 'channel', userId: null };
  }

  const looksLikePerson = USER_ID_PATTERN.test(trimmed) || trimmed.startsWith('@');
  if (looksLikePerson) {
    const userId = USER_ID_PATTERN.test(trimmed)
      ? trimmed
      : (await findUserByName(trimmed, timeoutMs, auth))?.id;

    if (!userId) throw new Error(`Slack user not found: ${target}`);

    const body = await slackPost<OpenResponse>(
      'conversations.open',
      { users: userId },
      timeoutMs,
      auth,
    );
    const channelId = body.channel?.id;
    if (!channelId) throw new Error(`Slack opened no conversation with ${target}`);

    return { channelId, kind: 'user', userId };
  }

  return {
    channelId: await resolveChannelId(trimmed, timeoutMs, auth),
    kind: 'channel',
    userId: null,
  };
}
