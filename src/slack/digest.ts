import { groupByThread, summarizeParticipants, type Participant } from './analyze';
import { resolveAuth } from './client';
import { fetchHistory, fetchThread, type HistoryOptions } from './messages';
import { DEFAULT_TIMEOUT_MS, type MessageRecord, type SlackAuth, type TimeWindow } from './types';

/**
 * 대화 한 줄을 응답에 싣는 형태.
 *
 * 비어 있는 항목은 빼서 담습니다. 한 번에 수백 줄이 나가는 자리라, 모든 메시지에
 * 빈 배열과 `null`을 달아 보내면 모델이 읽어야 할 양이 늘어납니다.
 */
export interface DigestEntry {
  ts: string;
  time: string;
  user: string;
  text: string;
  threadTs?: string;
  replyCount?: number;
  reactions?: string;
  files?: string[];
  permalink?: string;
}

/** 메시지를 응답에 실을 형태로 줄입니다. */
export function toDigestEntry(message: MessageRecord): DigestEntry {
  const entry: DigestEntry = {
    ts: message.ts,
    time: message.time,
    user: message.userName,
    text: message.text,
  };

  if (message.threadTs) entry.threadTs = message.threadTs;
  if (message.replyCount > 0) entry.replyCount = message.replyCount;
  if (message.reactions.length > 0) {
    entry.reactions = message.reactions
      .map((reaction) => `${reaction.name}:${reaction.count}`)
      .join(', ');
  }
  if (message.files.length > 0) entry.files = message.files;
  if (message.permalink) entry.permalink = message.permalink;

  return entry;
}

/** 채널 하나에서 모은 재료. */
export interface ChannelDigest {
  channel: string;
  channelId: string;
  window: TimeWindow;
  messageCount: number;
  /** 기간 안에 요청한 개수보다 많은 메시지가 남아 있는지. */
  hasMore: boolean;
  participants: Participant[];
  /** 스레드와 단독 메시지를 합한 주제 수. */
  threadCount: number;
  messages: MessageRecord[];
}

/**
 * 채널 하나의 대화와 통계를 모읍니다.
 *
 * B 그룹 도구가 공통으로 쓰는 재료입니다. 각 도구는 여기에 자기 관점의 후보를
 * 얹기만 하므로, 기간·정렬·참여자 집계가 도구마다 어긋나지 않습니다.
 */
export async function collectChannelDigest(options: HistoryOptions): Promise<ChannelDigest> {
  const history = await fetchHistory(options);

  return {
    channel: options.channel,
    channelId: history.channelId,
    window: history.window,
    messageCount: history.messageCount,
    hasMore: history.hasMore,
    participants: summarizeParticipants(history.messages),
    threadCount: groupByThread(history.messages).length,
    messages: history.messages,
  };
}

/** 여러 채널에서 모은 재료. 읽지 못한 채널은 `failures`에 남습니다. */
export interface MultiChannelDigest {
  window: TimeWindow;
  channels: ChannelDigest[];
  failures: { channel: string; reason: string }[];
  messageCount: number;
  participants: Participant[];
}

/** 분석 범위를 정하는 입력. `threadTs`를 주면 그 스레드만 봅니다. */
export interface ScopeOptions extends HistoryOptions {
  threadTs?: string;
}

/** 분석 대상이 된 메시지와 그 범위. */
export interface ScopeResult {
  scope: 'channel' | 'thread';
  channel: string;
  channelId: string;
  /** 스레드를 본 경우에는 기간 개념이 없으므로 `null` */
  window: TimeWindow | null;
  messageCount: number;
  participants: Participant[];
  messages: MessageRecord[];
}

/**
 * 채널 기간 또는 스레드 하나를 분석 범위로 모읍니다.
 *
 * 할 일·결정·진행 상황을 뽑는 도구들이 채널 전체와 스레드 하나에 모두 쓰이므로,
 * 범위를 고르는 판단을 한 곳에 모읍니다.
 */
export async function collectScope(options: ScopeOptions): Promise<ScopeResult> {
  if (options.threadTs) {
    const thread = await fetchThread({
      channel: options.channel,
      ts: options.threadTs,
      limit: options.limit,
      timeoutMs: options.timeoutMs,
      auth: options.auth,
    });
    const messages = thread.parent ? [thread.parent, ...thread.replies] : thread.replies;

    return {
      scope: 'thread',
      channel: options.channel,
      channelId: thread.channelId,
      window: null,
      messageCount: thread.messageCount,
      participants: summarizeParticipants(messages),
      messages,
    };
  }

  const digest = await collectChannelDigest(options);

  return {
    scope: 'channel',
    channel: digest.channel,
    channelId: digest.channelId,
    window: digest.window,
    messageCount: digest.messageCount,
    participants: digest.participants,
    messages: digest.messages,
  };
}

/** 사람 한 명이 어느 채널에서 얼마나 말했는지. */
export interface PersonActivity {
  name: string;
  messageCount: number;
  /** 발언한 채널 이름. 보고서에서 "누가 어디에 관여했는지"를 가립니다. */
  channels: string[];
}

/**
 * 채널 여러 곳의 발언을 사람 단위로 묶습니다.
 *
 * 일일 보고서는 채널이 아니라 사람을 기준으로 읽히므로, 채널별 집계를 사람 쪽으로
 * 돌려놓습니다. 발언 수가 많은 사람부터 정렬합니다.
 */
export function summarizeByPerson(digests: readonly ChannelDigest[]): PersonActivity[] {
  const byName = new Map<string, PersonActivity>();

  for (const digest of digests) {
    for (const participant of digest.participants) {
      const existing = byName.get(participant.name);
      if (existing) {
        existing.messageCount += participant.messageCount;
        if (!existing.channels.includes(digest.channel)) existing.channels.push(digest.channel);
        continue;
      }
      byName.set(participant.name, {
        name: participant.name,
        messageCount: participant.messageCount,
        channels: [digest.channel],
      });
    }
  }

  return [...byName.values()].sort((left, right) => right.messageCount - left.messageCount);
}

/** 쉼표로 이은 채널 목록을 쪼갭니다. 빈 항목과 중복은 버립니다. */
export function parseChannelList(channels: string): string[] {
  return [
    ...new Set(
      channels
        .split(',')
        .map((channel) => channel.trim())
        .filter(Boolean),
    ),
  ];
}

/**
 * 채널 여러 곳의 대화를 모읍니다.
 *
 * 한 채널을 읽지 못해도 나머지는 돌려줍니다. 보고서를 만드는 자리에서 권한이 없는
 * 채널 하나 때문에 전체가 실패하면, 어느 채널이 문제인지도 알 수 없게 됩니다.
 */
export async function collectMultiChannelDigest(
  channels: readonly string[],
  options: Omit<HistoryOptions, 'channel'> = {},
): Promise<MultiChannelDigest> {
  if (channels.length === 0) throw new Error('no channel given');

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const auth: SlackAuth = options.auth ?? resolveAuth();

  const settled = await Promise.allSettled(
    channels.map((channel) => collectChannelDigest({ ...options, channel, timeoutMs, auth })),
  );

  const collected: ChannelDigest[] = [];
  const failures: { channel: string; reason: string }[] = [];

  for (const [index, result] of settled.entries()) {
    if (result.status === 'fulfilled') collected.push(result.value);
    else failures.push({ channel: channels[index], reason: (result.reason as Error).message });
  }

  if (collected.length === 0) {
    throw new Error(
      `every channel failed — ${failures.map((failure) => `${failure.channel}: ${failure.reason}`).join('; ')}`,
    );
  }

  const everyMessage = collected.flatMap((digest) => digest.messages);

  return {
    window: collected[0].window,
    channels: collected,
    failures,
    messageCount: everyMessage.length,
    participants: summarizeParticipants(everyMessage),
  };
}
