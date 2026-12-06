import type {
  ChannelSummary,
  MessageRecord,
  SlackRawChannel,
  SlackRawMessage,
  SlackRawUser,
  UserSummary,
} from './types';

/**
 * Slack의 `ts`를 ISO 8601로 바꿉니다.
 *
 * `ts`는 `"1700000000.000100"`처럼 epoch 초에 마이크로초가 붙은 문자열입니다.
 * `Date`는 밀리초를 받으므로 1000을 곱합니다. 읽을 수 없는 값은 `ts`를 그대로
 * 돌려줘서, 정리 과정이 원본을 잃지 않게 합니다.
 */
export function tsToIso(ts: string): string {
  const seconds = Number.parseFloat(ts);
  if (!Number.isFinite(seconds)) return ts;
  return new Date(seconds * 1000).toISOString();
}

/**
 * 시각을 Slack의 `ts` 형식(epoch 초)으로 바꿉니다.
 *
 * `oldest`·`latest`는 초 단위를 받으므로 소수점 아래 여섯 자리까지 적습니다.
 */
export function dateToTs(date: Date): string {
  return (date.getTime() / 1000).toFixed(6);
}

/** 사용자의 표시 이름을 고릅니다. 표시 이름 → 실명 → 계정명 순입니다. */
export function displayName(user: SlackRawUser): string {
  return (
    user.profile?.display_name?.trim() ||
    user.profile?.real_name?.trim() ||
    user.real_name?.trim() ||
    user.name?.trim() ||
    user.id
  );
}

/** Slack이 본문에 쓰는 HTML 엔티티를 되돌립니다. */
function decodeEntities(text: string): string {
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/**
 * Slack 본문의 표시용 표기를 사람이 읽는 형태로 바꿉니다.
 *
 * Slack은 멘션과 링크를 `<@U123>`, `<#C123|general>`, `<https://x|label>`처럼
 * 꺾쇠로 감싸 내려줍니다. 그대로 두면 요약하는 모델이 `U123`을 사람 이름으로 읽지
 * 못하므로, 아는 id는 이름으로 바꾸고 모르는 id는 꺾쇠만 벗겨 둡니다.
 *
 * @param names - 사용자 id → 표시 이름. 비어 있으면 id가 그대로 남습니다
 */
export function renderText(text: string, names: Map<string, string> = new Map()): string {
  const rendered = text
    // <@U123> 또는 <@U123|name>
    .replace(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g, (_match, id: string) => `@${names.get(id) ?? id}`)
    // <#C123|general> 또는 <#C123>
    .replace(/<#(C[A-Z0-9]+)(?:\|([^>]*))?>/g, (_match, id: string, name?: string) =>
      name ? `#${name}` : `#${id}`,
    )
    // <!subteam^S123|@team> — 사용자 그룹 멘션
    .replace(/<!subteam\^[A-Z0-9]+(?:\|([^>]*))?>/g, (_match, label?: string) => label ?? '@group')
    // <!here>, <!channel>, <!everyone>
    .replace(/<!(here|channel|everyone)(?:\|[^>]*)?>/g, (_match, keyword: string) => `@${keyword}`)
    // <https://example.com|라벨> → 라벨 (주소)
    .replace(
      /<(https?:\/\/[^|>]+)\|([^>]*)>/g,
      (_match, url: string, label: string) => `${label} (${url})`,
    )
    // <https://example.com>
    .replace(/<(https?:\/\/[^>]+)>/g, (_match, url: string) => url);

  return decodeEntities(rendered).trim();
}

/** Slack 메시지를 도구가 돌려주는 형태로 정리합니다. */
export function toMessageRecord(
  raw: SlackRawMessage,
  names: Map<string, string> = new Map(),
): MessageRecord {
  const user = raw.user ?? null;

  return {
    ts: raw.ts,
    time: tsToIso(raw.ts),
    user,
    userName: user ? (names.get(user) ?? user) : (raw.username ?? raw.bot_id ?? 'unknown'),
    text: renderText(raw.text ?? '', names),
    // Slack은 부모 메시지에도 thread_ts를 ts와 같은 값으로 달아 준다. 스레드에
    // 속하지 않은 메시지와 구분되도록 그 경우는 null로 둔다.
    threadTs: raw.thread_ts && raw.thread_ts !== raw.ts ? raw.thread_ts : null,
    replyCount: raw.reply_count ?? 0,
    reactions: (raw.reactions ?? []).map((reaction) => ({
      name: reaction.name ?? 'unknown',
      count: reaction.count ?? 0,
    })),
    files: (raw.files ?? []).map((file) => file.name ?? file.filetype ?? 'file'),
    permalink: raw.permalink ?? null,
    subtype: raw.subtype ?? null,
  };
}

/** Slack 대화를 도구가 돌려주는 형태로 정리합니다. */
export function toChannelSummary(raw: SlackRawChannel): ChannelSummary {
  return {
    id: raw.id,
    name: raw.name ?? (raw.is_im ? 'direct-message' : raw.id),
    isPrivate: raw.is_private ?? false,
    isArchived: raw.is_archived ?? false,
    isMember: raw.is_member ?? false,
    memberCount: raw.num_members ?? null,
    topic: raw.topic?.value?.trim() ?? '',
    purpose: raw.purpose?.value?.trim() ?? '',
  };
}

/** Slack 사용자를 도구가 돌려주는 형태로 정리합니다. */
export function toUserSummary(raw: SlackRawUser): UserSummary {
  return {
    id: raw.id,
    name: displayName(raw),
    realName: raw.profile?.real_name?.trim() || raw.real_name?.trim() || '',
    title: raw.profile?.title?.trim() ?? '',
    statusText: raw.profile?.status_text?.trim() ?? '',
    isBot: raw.is_bot ?? false,
    isDeleted: raw.deleted ?? false,
    timezone: raw.tz ?? null,
  };
}
