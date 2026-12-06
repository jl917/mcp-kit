import { resolveChannelId, resolveTarget, type MessageTarget } from './channels';
import { resolveAuth, slackGet, slackPost } from './client';
import { toMessageRecord } from './normalize';
import { clampLimit, resolveWindow, type WindowOptions } from './query';
import { buildPermalink, fetchAuthInfo } from './team';
import { resolveUserNames } from './users';
import {
  DEFAULT_MESSAGE_LIMIT,
  DEFAULT_SEARCH_COUNT,
  DEFAULT_TIMEOUT_MS,
  MAX_MESSAGE_LIMIT,
  MAX_SEARCH_COUNT,
  type MessageRecord,
  type SearchSort,
  type SlackAuth,
  type SlackEnvelope,
  type SlackRawMessage,
  type TimeWindow,
} from './types';

interface HistoryResponse extends SlackEnvelope {
  messages?: SlackRawMessage[];
  has_more?: boolean;
}

interface SearchResponse extends SlackEnvelope {
  messages?: {
    total?: number;
    pagination?: { page?: number; page_count?: number; total_count?: number };
    matches?: SlackRawMessage[];
  };
}

interface PostResponse extends SlackEnvelope {
  ts?: string;
  channel?: string;
}

/** 공통 호출 옵션. */
interface CallOptions {
  timeoutMs?: number;
  auth?: SlackAuth;
}

/**
 * 메시지에 보낸 사람 이름과 고유 주소를 채웁니다.
 *
 * 워크스페이스 주소를 읽지 못해도 본문은 돌려줘야 하므로, 실패하면 주소 없이
 * 넘어갑니다. 이름을 못 찾은 사용자는 id가 그대로 남습니다.
 */
async function decorate(
  raw: readonly SlackRawMessage[],
  channelId: string,
  timeoutMs: number,
  auth: SlackAuth,
): Promise<MessageRecord[]> {
  const names = await resolveUserNames(
    raw.map((message) => message.user).filter((user): user is string => Boolean(user)),
    timeoutMs,
    auth,
  );

  let teamUrl = '';
  try {
    teamUrl = (await fetchAuthInfo(timeoutMs, auth)).teamUrl;
  } catch {
    teamUrl = '';
  }

  return raw.map((message) => {
    const record = toMessageRecord(message, names);
    return {
      ...record,
      permalink:
        record.permalink ?? buildPermalink(teamUrl, message.channel?.id ?? channelId, message.ts),
    };
  });
}

/** 채널 대화 내역을 읽는 입력. */
export interface HistoryOptions extends WindowOptions, CallOptions {
  /** 채널 이름(`#dev`, `dev`) 또는 id(`C123`). */
  channel: string;
  /** 가져올 메시지 수. 1~1000이며 기본값은 100입니다. */
  limit?: number;
  /** 시스템 메시지(참여·퇴장·이름 변경)를 포함할지. 기본값은 제외입니다. */
  includeSystem?: boolean;
}

/** 채널 대화 내역 조회 결과. */
export interface HistoryResult {
  channelId: string;
  window: TimeWindow;
  messageCount: number;
  /** 기간 안에 요청한 개수보다 많은 메시지가 남아 있는지. */
  hasMore: boolean;
  /** 오래된 것부터 정렬된 메시지. */
  messages: MessageRecord[];
}

/**
 * 채널 대화 내역을 읽습니다.
 *
 * Slack은 최신 메시지부터 내려주지만, 요약하는 모델이 흐름을 따라갈 수 있도록
 * 오래된 것부터 정렬해 돌려줍니다. 시스템 메시지(`subtype`이 있는 참여·퇴장 알림)는
 * 대화 내용이 아니므로 기본적으로 걷어냅니다.
 */
export async function fetchHistory(options: HistoryOptions): Promise<HistoryResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const auth = options.auth ?? resolveAuth();
  const limit = clampLimit(options.limit, DEFAULT_MESSAGE_LIMIT, MAX_MESSAGE_LIMIT);
  const window = resolveWindow(options);
  const channelId = await resolveChannelId(options.channel, timeoutMs, auth);

  const collected: SlackRawMessage[] = [];
  let cursor: string | undefined;
  let hasMore = false;

  do {
    const body = await slackGet<HistoryResponse>(
      'conversations.history',
      {
        channel: channelId,
        limit: Math.min(limit - collected.length, MAX_MESSAGE_LIMIT),
        oldest: window.oldest,
        latest: window.latest,
        cursor,
      },
      timeoutMs,
      auth,
    );

    collected.push(...(body.messages ?? []));
    cursor = body.response_metadata?.next_cursor || undefined;
    hasMore = Boolean(body.has_more);
  } while (cursor && collected.length < limit);

  const trimmed = collected
    .slice(0, limit)
    .filter((message) => options.includeSystem || !message.subtype);
  const messages = await decorate(trimmed, channelId, timeoutMs, auth);
  messages.sort((left, right) => Number.parseFloat(left.ts) - Number.parseFloat(right.ts));

  return {
    channelId,
    window,
    messageCount: messages.length,
    hasMore: hasMore || collected.length > limit,
    messages,
  };
}

/** 스레드를 읽는 입력. */
export interface ThreadOptions extends CallOptions {
  channel: string;
  /** 스레드 부모 메시지의 `ts`. 답글의 `ts`를 줘도 Slack이 같은 스레드를 돌려줍니다. */
  ts: string;
  /** 가져올 메시지 수. 1~1000이며 기본값은 1000입니다. */
  limit?: number;
}

/** 스레드 조회 결과. */
export interface ThreadResult {
  channelId: string;
  parentTs: string;
  /** 스레드를 시작한 메시지. 찾지 못하면 `null` */
  parent: MessageRecord | null;
  /** 부모를 뺀 답글. 오래된 것부터 정렬됩니다. */
  replies: MessageRecord[];
  /** 부모를 포함한 전체 메시지 수. */
  messageCount: number;
  participants: string[];
}

/**
 * 스레드 전체를 읽습니다.
 *
 * `conversations.replies`는 부모 메시지를 첫 항목으로 함께 돌려주므로, 부모와
 * 답글을 나눠 담아 "누가 무엇을 물었고 어떤 답이 달렸는지"가 바로 드러나게 합니다.
 */
export async function fetchThread(options: ThreadOptions): Promise<ThreadResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const auth = options.auth ?? resolveAuth();
  const limit = clampLimit(options.limit, MAX_MESSAGE_LIMIT, MAX_MESSAGE_LIMIT);
  const channelId = await resolveChannelId(options.channel, timeoutMs, auth);

  const collected: SlackRawMessage[] = [];
  let cursor: string | undefined;

  do {
    const body = await slackGet<HistoryResponse>(
      'conversations.replies',
      {
        channel: channelId,
        ts: options.ts,
        limit: Math.min(limit - collected.length, MAX_MESSAGE_LIMIT),
        cursor,
      },
      timeoutMs,
      auth,
    );

    collected.push(...(body.messages ?? []));
    cursor = body.response_metadata?.next_cursor || undefined;
  } while (cursor && collected.length < limit);

  const messages = await decorate(collected.slice(0, limit), channelId, timeoutMs, auth);
  messages.sort((left, right) => Number.parseFloat(left.ts) - Number.parseFloat(right.ts));

  const parentTs = collected[0]?.thread_ts ?? collected[0]?.ts ?? options.ts;
  const parent = messages.find((message) => message.ts === parentTs) ?? null;

  return {
    channelId,
    parentTs,
    parent,
    replies: messages.filter((message) => message.ts !== parentTs),
    messageCount: messages.length,
    participants: [...new Set(messages.map((message) => message.userName))],
  };
}

/** 메시지를 검색하는 입력. */
export interface SearchOptions extends CallOptions {
  /** 검색어. `in:#dev`, `from:@jane`, `after:2026-12-01` 같은 Slack 연산자를 받습니다. */
  query: string;
  /** 가져올 결과 수. 1~100이며 기본값은 20입니다. */
  count?: number;
  /** 1부터 세는 쪽 번호. */
  page?: number;
  /** 정렬 기준. 기본값은 `score`입니다. */
  sort?: SearchSort;
}

/** 검색 결과. */
export interface SearchResult {
  query: string;
  total: number;
  page: number;
  pageCount: number;
  matches: (MessageRecord & { channelId: string | null; channelName: string | null })[];
}

/**
 * 메시지를 검색합니다.
 *
 * `search.messages`는 사용자 토큰(`xoxp-`, `search:read`)만 받습니다. 봇 토큰으로는
 * 쓸 수 없으므로 사용자 토큰을 먼저 고르고, 없으면 Slack이 돌려주는
 * `not_allowed_token_type`을 그대로 전달합니다.
 */
export async function searchMessages(options: SearchOptions): Promise<SearchResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const auth = options.auth ?? resolveAuth();
  const count = clampLimit(options.count, DEFAULT_SEARCH_COUNT, MAX_SEARCH_COUNT);

  const body = await slackGet<SearchResponse>(
    'search.messages',
    {
      query: options.query,
      count,
      page: clampLimit(options.page, 1, 100),
      sort: options.sort ?? 'score',
    },
    timeoutMs,
    auth,
    'user',
  );

  const matches = body.messages?.matches ?? [];
  const decorated = await decorate(matches, '', timeoutMs, auth);

  return {
    query: options.query,
    total: body.messages?.total ?? body.messages?.pagination?.total_count ?? decorated.length,
    page: body.messages?.pagination?.page ?? 1,
    pageCount: body.messages?.pagination?.page_count ?? 1,
    matches: decorated.map((record, index) => ({
      ...record,
      channelId: matches[index]?.channel?.id ?? null,
      channelName: matches[index]?.channel?.name ?? null,
    })),
  };
}

/** 메시지를 보내는 입력. */
export interface PostOptions extends CallOptions {
  /** 채널(`#dev`, `C123`) 또는 사람(`@jane`, `U123`). */
  target: string;
  text: string;
  /** 스레드 부모의 `ts`. 주면 그 스레드의 답글로 달립니다. */
  threadTs?: string;
  /** 스레드 답글을 채널에도 함께 보일지. 기본값은 `false`입니다. */
  replyBroadcast?: boolean;
}

/** 메시지 전송 결과. */
export interface PostResult {
  channelId: string;
  /** 채널에 보냈는지 1:1 대화로 보냈는지. */
  kind: MessageTarget['kind'];
  ts: string;
  permalink: string | null;
}

/**
 * 메시지를 보냅니다.
 *
 * 대상이 사람이면 1:1 대화를 먼저 열고 그 채널로 보냅니다. 스레드에 답글을 달 때는
 * `threadTs`에 부모의 `ts`를 줍니다.
 *
 * @throws 본문이 비었거나, 대상을 찾지 못했거나, Slack이 거절한 경우
 */
export async function postMessage(options: PostOptions): Promise<PostResult> {
  const text = options.text?.trim();
  if (!text) throw new Error('text is empty — Slack rejects a message with no body');

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const auth = options.auth ?? resolveAuth();
  const target = await resolveTarget(options.target, timeoutMs, auth);

  const body = await slackPost<PostResponse>(
    'chat.postMessage',
    {
      channel: target.channelId,
      text,
      thread_ts: options.threadTs,
      reply_broadcast: options.threadTs && options.replyBroadcast ? true : undefined,
    },
    timeoutMs,
    auth,
  );

  const ts = body.ts ?? '';
  let teamUrl = '';
  try {
    teamUrl = (await fetchAuthInfo(timeoutMs, auth)).teamUrl;
  } catch {
    teamUrl = '';
  }

  return {
    channelId: body.channel ?? target.channelId,
    kind: target.kind,
    ts,
    permalink: ts ? buildPermalink(teamUrl, body.channel ?? target.channelId, ts) : null,
  };
}

/** 리액션을 추가하는 입력. */
export interface ReactionOptions extends CallOptions {
  channel: string;
  /** 리액션을 달 메시지의 `ts`. */
  ts: string;
  /** 이모지 이름. `:` 없이 적습니다 (예: `thumbsup`). */
  name: string;
}

/** 리액션 추가 결과. */
export interface ReactionResult {
  channelId: string;
  ts: string;
  reaction: string;
}

/**
 * 메시지에 이모지 리액션을 추가합니다.
 *
 * `:thumbsup:`처럼 콜론을 붙여 보내면 Slack이 `invalid_name`으로 거절하므로
 * 양쪽 콜론을 떼고 보냅니다.
 *
 * @throws 이름이 비었거나 Slack이 거절한 경우 (`already_reacted` 등)
 */
export async function addReaction(options: ReactionOptions): Promise<ReactionResult> {
  const name = options.name?.trim().replace(/^:|:$/g, '');
  if (!name) throw new Error('name is empty — give an emoji name such as thumbsup');

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const auth = options.auth ?? resolveAuth();
  const channelId = await resolveChannelId(options.channel, timeoutMs, auth);

  await slackPost<SlackEnvelope>(
    'reactions.add',
    { channel: channelId, timestamp: options.ts, name },
    timeoutMs,
    auth,
  );

  return { channelId, ts: options.ts, reaction: name };
}
