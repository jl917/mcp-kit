import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { clearAuthCache, clearChannelCache, clearUserCache } from '@/slack/index';
import { tools } from '@/tools/index';

/** 2026-12-06T04:00:00Z. 고정된 기준이 없으면 기간 검증이 흔들린다. */
const BASE = 1796529600;

const ts = (offset: number) => `${BASE + offset}.000000`;

/**
 * Slack의 실제 식별자 형식.
 *
 * 짧게 줄여 쓰면 `resolveTarget()`이 id로 알아보지 못합니다 — 채널 이름과 id를
 * 가리는 기준이 접두 문자 + 영숫자 여섯 자 이상이기 때문입니다.
 */
const C_DEV = 'C01DEV0001';
const C_DESIGN = 'C01DSGN002';
const U_JANE = 'U01JANE001';
const U_BOB = 'U01BOB0002';
const D_BOB = 'D01BOB0003';

type Route = (params: URLSearchParams, body: Record<string, unknown>) => unknown;

const DIRECTORY = [
  { id: U_JANE, name: 'jane.acct', real_name: 'Jane Roe', profile: { display_name: 'jane' } },
  { id: U_BOB, name: 'bob.acct', real_name: 'Bob Kim', profile: { display_name: 'bob' } },
];

const CHANNELS = [
  { id: C_DEV, name: 'dev', is_private: false, is_member: true, num_members: 12 },
  { id: C_DESIGN, name: 'design', is_private: true, is_member: true, num_members: 5 },
];

/**
 * 채널 대화 내역. Slack은 최신 메시지부터 내려주므로 그 순서로 둔다 — 도구가
 * 오래된 순으로 되돌려 놓는지 함께 검증된다.
 */
const HISTORY = [
  { ts: ts(1200), user: U_JANE, text: `<@${U_BOB}> 릴리스 노트 작성 부탁해요` },
  { ts: ts(900), user: U_BOB, text: '네 확인했습니다', thread_ts: ts(600) },
  { ts: ts(600), user: U_BOB, text: '내일 오전 배포로 결정했습니다', reply_count: 1 },
  { ts: ts(300), user: U_BOB, text: 'bob 님이 참여했습니다', subtype: 'channel_join' },
  { ts: ts(0), user: U_JANE, text: '배포 언제 하나요?' },
];

const THREAD = [
  { ts: ts(600), user: U_BOB, text: '내일 오전 배포로 결정했습니다', thread_ts: ts(600) },
  { ts: ts(900), user: U_JANE, text: '네 확인했습니다', thread_ts: ts(600) },
];

let routes: Record<string, Route>;

const fetchMock = rs.fn<typeof fetch>();
const realFetch = globalThis.fetch;

function respond(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

/** 기본 응답. 각 테스트는 필요한 것만 덮어쓴다. */
function defaultRoutes(): Record<string, Route> {
  return {
    'auth.test': () => ({
      ok: true,
      url: 'https://team.slack.com/',
      team: 'Team',
      team_id: 'T0',
      user: 'kit-bot',
      user_id: 'U01BOT0000',
    }),
    'users.info': (params) => {
      const found = DIRECTORY.find((member) => member.id === params.get('user'));
      return found ? { ok: true, user: found } : { ok: false, error: 'user_not_found' };
    },
    'users.list': () => ({ ok: true, members: DIRECTORY }),
    'conversations.list': () => ({ ok: true, channels: CHANNELS }),
    'conversations.history': () => ({ ok: true, messages: HISTORY, has_more: false }),
    'conversations.replies': () => ({ ok: true, messages: THREAD }),
    'conversations.open': () => ({ ok: true, channel: { id: D_BOB } }),
    'chat.postMessage': (_params, body) => ({ ok: true, ts: ts(5000), channel: body.channel }),
    'reactions.add': () => ({ ok: true }),
    'search.messages': () => ({
      ok: true,
      messages: {
        total: 1,
        pagination: { page: 1, page_count: 1, total_count: 1 },
        matches: [
          {
            ts: ts(600),
            user: U_BOB,
            text: '내일 오전 배포로 결정했습니다',
            channel: { id: C_DEV, name: 'dev' },
            permalink: 'https://team.slack.com/archives/C1/p1796530200000000',
          },
        ],
      },
    }),
  };
}

beforeEach(() => {
  routes = defaultRoutes();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    const method = url.pathname.replace('/api/', '');
    const route = routes[method];
    if (!route) return respond({ ok: false, error: `unmocked_${method}` });
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    return respond(route(url.searchParams, body));
  });

  globalThis.fetch = fetchMock;
  process.env.SLACK_BOT_TOKEN = 'xoxb-test';
  delete process.env.SLACK_USER_TOKEN;
  clearUserCache();
  clearChannelCache();
  clearAuthCache();
});

afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.SLACK_BOT_TOKEN;
  delete process.env.SLACK_USER_TOKEN;
});

/**
 * 도구 하나.
 *
 * MCP의 `content`는 텍스트·이미지·오디오를 아우르는 유니온이라 `text`를 바로 꺼낼
 * 수 없습니다. 이 도구들은 전부 텍스트만 돌려주므로 읽는 자리에서 좁힙니다.
 */
type ToolLike = { handler: (input: never) => Promise<unknown> };

/** 도구가 돌려준 첫 텍스트 블록을 꺼낸다. */
function readText(result: unknown): string {
  const content = (result as { content?: { text?: string }[] }).content ?? [];
  return content[0]?.text ?? '';
}

/** 도구를 부르고 본문을 JSON으로 되읽는다. */
async function call(
  tool: ToolLike,
  input: Record<string, unknown>,
): Promise<Record<string, never>> {
  const body = readText(await tool.handler(input as never));
  if (body.startsWith('Error:')) throw new Error(body);
  return JSON.parse(body) as Record<string, never>;
}

/** 도구가 오류 문장을 돌려줬는지 확인한다. */
async function callRaw(tool: ToolLike, input: Record<string, unknown>): Promise<string> {
  return readText(await tool.handler(input as never));
}

/** 특정 메서드로 간 호출의 쿼리와 본문을 꺼낸다. */
function callsTo(method: string): { params: URLSearchParams; body: Record<string, unknown> }[] {
  return fetchMock.mock.calls
    .filter(([input]) => String(input).includes(`/api/${method}`))
    .map(([input, init]) => ({
      params: new URL(String(input)).searchParams,
      body: (init as RequestInit)?.body
        ? (JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>)
        : {},
    }));
}

const NO_WINDOW = { limit: null, since: null, until: null, hours: null, timeoutMs: null };

describe('slack_send_message', () => {
  it('should post to a channel named by hand and report where it landed', async () => {
    const result = await call(tools.slackSendMessageTool, {
      target: '#dev',
      text: '배포 시작합니다',
      threadTs: null,
      replyBroadcast: null,
      timeoutMs: null,
    });

    expect(result).toMatchObject({ channelId: C_DEV, kind: 'channel', ts: ts(5000) });
    expect(result.permalink).toBe(`https://team.slack.com/archives/${C_DEV}/p${BASE + 5000}000000`);
    expect(callsTo('chat.postMessage')[0].body).toMatchObject({
      channel: C_DEV,
      text: '배포 시작합니다',
    });
  });

  // 사람에게 보낼 때는 1:1 대화를 먼저 열어야 어디로 갔는지가 응답에 남는다.
  it('should open a direct message when the target is a person', async () => {
    const result = await call(tools.slackSendMessageTool, {
      target: '@bob',
      text: '확인 부탁해요',
      threadTs: null,
      replyBroadcast: null,
      timeoutMs: null,
    });

    expect(result).toMatchObject({ channelId: D_BOB, kind: 'user' });
    expect(callsTo('conversations.open')[0].body).toEqual({ users: U_BOB });
  });

  it('should take a user id directly', async () => {
    await call(tools.slackSendMessageTool, {
      target: U_JANE,
      text: 'hi',
      threadTs: null,
      replyBroadcast: null,
      timeoutMs: null,
    });

    expect(callsTo('conversations.open')[0].body).toEqual({ users: U_JANE });
  });

  it('should send reply_broadcast only together with a thread', async () => {
    await call(tools.slackSendMessageTool, {
      target: C_DEV,
      text: 'hi',
      threadTs: ts(600),
      replyBroadcast: true,
      timeoutMs: null,
    });

    expect(callsTo('chat.postMessage')[0].body).toMatchObject({
      thread_ts: ts(600),
      reply_broadcast: true,
    });

    await call(tools.slackSendMessageTool, {
      target: C_DEV,
      text: 'hi',
      threadTs: null,
      replyBroadcast: true,
      timeoutMs: null,
    });

    expect(callsTo('chat.postMessage')[1].body.reply_broadcast).toBeUndefined();
  });

  it('should refuse an empty body before calling Slack', async () => {
    const body = await callRaw(tools.slackSendMessageTool, {
      target: C_DEV,
      text: '   ',
      threadTs: null,
      replyBroadcast: null,
      timeoutMs: null,
    });

    expect(body).toMatch(/Error: text is empty/);
    expect(callsTo('chat.postMessage')).toHaveLength(0);
  });

  // Slack의 오류 코드를 그대로 전달해야 권한 문제와 오타를 구분할 수 있다.
  it('should pass a Slack error code through', async () => {
    routes['chat.postMessage'] = () => ({ ok: false, error: 'not_in_channel' });

    expect(
      await callRaw(tools.slackSendMessageTool, {
        target: C_DEV,
        text: 'hi',
        threadTs: null,
        replyBroadcast: null,
        timeoutMs: null,
      }),
    ).toMatch(/not_in_channel/);
  });

  it('should report a channel name it cannot find', async () => {
    expect(
      await callRaw(tools.slackSendMessageTool, {
        target: '#nope',
        text: 'hi',
        threadTs: null,
        replyBroadcast: null,
        timeoutMs: null,
      }),
    ).toMatch(/channel not found: #nope/);
  });
});

describe('slack_reply_thread', () => {
  it('should attach the reply to the given thread', async () => {
    const result = await call(tools.slackReplyThreadTool, {
      channel: 'dev',
      threadTs: ts(600),
      text: '확인했습니다',
      replyBroadcast: null,
      timeoutMs: null,
    });

    expect(result.channelId).toBe(C_DEV);
    expect(callsTo('chat.postMessage')[0].body).toMatchObject({
      channel: C_DEV,
      thread_ts: ts(600),
      text: '확인했습니다',
    });
  });
});

describe('slack_add_reaction', () => {
  it('should strip the colons Slack rejects', async () => {
    const result = await call(tools.slackAddReactionTool, {
      channel: 'dev',
      ts: ts(0),
      name: ':thumbsup:',
      timeoutMs: null,
    });

    expect(result).toEqual({ channelId: C_DEV, ts: ts(0), reaction: 'thumbsup' });
    expect(callsTo('reactions.add')[0].body).toMatchObject({ name: 'thumbsup' });
  });

  it('should refuse an empty name before calling Slack', async () => {
    expect(
      await callRaw(tools.slackAddReactionTool, {
        channel: C_DEV,
        ts: ts(0),
        name: '::',
        timeoutMs: null,
      }),
    ).toMatch(/Error: name is empty/);
    expect(callsTo('reactions.add')).toHaveLength(0);
  });
});

describe('slack_list_channels', () => {
  it('should report each conversation with the fields a caller picks by', async () => {
    const result = await call(tools.slackListChannelsTool, {
      types: null,
      limit: null,
      includeArchived: null,
      timeoutMs: null,
    });

    expect(result.channelCount).toBe(2);
    expect(result.channels).toEqual([
      {
        id: C_DEV,
        name: 'dev',
        isPrivate: false,
        isArchived: false,
        isMember: true,
        memberCount: 12,
        topic: '',
        purpose: '',
      },
      {
        id: C_DESIGN,
        name: 'design',
        isPrivate: true,
        isArchived: false,
        isMember: true,
        memberCount: 5,
        topic: '',
        purpose: '',
      },
    ]);
  });

  it('should exclude archived channels unless asked', async () => {
    await call(tools.slackListChannelsTool, {
      types: null,
      limit: null,
      includeArchived: null,
      timeoutMs: null,
    });
    expect(callsTo('conversations.list')[0].params.get('exclude_archived')).toBe('true');

    clearChannelCache();
    await call(tools.slackListChannelsTool, {
      types: 'im',
      limit: null,
      includeArchived: true,
      timeoutMs: null,
    });
    const second = callsTo('conversations.list')[1].params;
    expect(second.get('exclude_archived')).toBe('false');
    expect(second.get('types')).toBe('im');
  });
});

describe('slack_get_channel_history', () => {
  it('should return the window oldest first with names resolved', async () => {
    const result = await call(tools.slackGetChannelHistoryTool, {
      channel: 'dev',
      includeSystem: null,
      ...NO_WINDOW,
    });

    expect(result.channelId).toBe(C_DEV);
    const messages = result.messages as unknown as { user: string; text: string }[];
    expect(messages.map((message) => message.text)).toEqual([
      '배포 언제 하나요?',
      '내일 오전 배포로 결정했습니다',
      '네 확인했습니다',
      '@bob 릴리스 노트 작성 부탁해요',
    ]);
    expect(messages[0].user).toBe('jane');
  });

  it('should keep system messages out unless asked', async () => {
    const withSystem = await call(tools.slackGetChannelHistoryTool, {
      channel: 'dev',
      includeSystem: true,
      ...NO_WINDOW,
    });

    expect(withSystem.messageCount).toBe(5);
  });

  it('should send the resolved window to Slack', async () => {
    await call(tools.slackGetChannelHistoryTool, {
      channel: C_DEV,
      includeSystem: null,
      limit: 50,
      since: '2026-12-06T00:00:00Z',
      until: '2026-12-06T12:00:00Z',
      hours: null,
      timeoutMs: null,
    });

    const params = callsTo('conversations.history')[0].params;
    expect(params.get('oldest')).toBe('1796515200.000000');
    expect(params.get('latest')).toBe('1796558400.000000');
    expect(params.get('limit')).toBe('50');
  });

  it('should report an unreadable date instead of guessing', async () => {
    expect(
      await callRaw(tools.slackGetChannelHistoryTool, {
        channel: C_DEV,
        includeSystem: null,
        ...NO_WINDOW,
        since: '어제',
      }),
    ).toMatch(/since is not a readable date/);
  });
});

describe('slack_get_thread', () => {
  it('should split the parent from its replies', async () => {
    const result = await call(tools.slackGetThreadTool, {
      channel: 'dev',
      ts: ts(600),
      limit: null,
      timeoutMs: null,
    });

    expect(result.parentTs).toBe(ts(600));
    expect((result.parent as unknown as { user: string }).user).toBe('bob');
    expect(result.replies).toHaveLength(1);
    expect(result.participants).toEqual(['bob', 'jane']);
    expect(callsTo('conversations.replies')[0].params.get('ts')).toBe(ts(600));
  });
});

describe('slack_search_messages', () => {
  it('should report the channel each match came from', async () => {
    const result = await call(tools.slackSearchMessagesTool, {
      query: 'in:#dev 배포',
      count: null,
      page: null,
      sort: null,
      timeoutMs: null,
    });

    expect(result.total).toBe(1);
    const matches = result.matches as unknown as { channelName: string; permalink: string }[];
    expect(matches[0].channelName).toBe('dev');
    expect(matches[0].permalink).toBe('https://team.slack.com/archives/C1/p1796530200000000');
    expect(callsTo('search.messages')[0].params.get('sort')).toBe('score');
  });

  // search.messages는 사용자 토큰만 받는다. 있으면 그것을 써야 한다.
  it('should use the user token when one is set', async () => {
    process.env.SLACK_USER_TOKEN = 'xoxp-test';

    await call(tools.slackSearchMessagesTool, {
      query: '배포',
      count: null,
      page: null,
      sort: 'timestamp',
      timeoutMs: null,
    });

    const headers = fetchMock.mock.calls.find(([input]) =>
      String(input).includes('search.messages'),
    )?.[1]?.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer xoxp-test');
  });

  it('should pass the token-type refusal through', async () => {
    routes['search.messages'] = () => ({ ok: false, error: 'not_allowed_token_type' });

    expect(
      await callRaw(tools.slackSearchMessagesTool, {
        query: '배포',
        count: null,
        page: null,
        sort: null,
        timeoutMs: null,
      }),
    ).toMatch(/not_allowed_token_type/);
  });
});

describe('slack_get_user_info', () => {
  it('should read a user by id', async () => {
    const result = await call(tools.slackGetUserInfoTool, { user: U_JANE, timeoutMs: null });

    expect(result).toMatchObject({ id: U_JANE, name: 'jane', realName: 'Jane Roe' });
    expect(callsTo('users.list')).toHaveLength(0);
  });

  it('should find a user by display name', async () => {
    const result = await call(tools.slackGetUserInfoTool, { user: '@bob', timeoutMs: null });

    expect(result).toMatchObject({ id: U_BOB, name: 'bob' });
    expect(callsTo('users.list')).toHaveLength(1);
  });

  it('should report a name it cannot find', async () => {
    expect(await callRaw(tools.slackGetUserInfoTool, { user: 'nobody', timeoutMs: null })).toMatch(
      /user not found: nobody/,
    );
  });
});

describe('slack_summarize_channel', () => {
  it('should hand over the transcript with participant counts', async () => {
    const result = await call(tools.slackSummarizeChannelTool, { channel: 'dev', ...NO_WINDOW });

    expect(result.messageCount).toBe(4);
    // 동순위는 먼저 말한 사람이 앞에 온다 — 메시지를 오래된 순으로 세기 때문이다.
    expect(result.participants).toEqual([
      { id: U_JANE, name: 'jane', messageCount: 2 },
      { id: U_BOB, name: 'bob', messageCount: 2 },
    ]);
    // 스레드 하나(ts 600)와 단독 메시지 둘.
    expect(result.threadCount).toBe(3);
  });
});

describe('slack_summarize_thread', () => {
  it('should hand over the whole thread', async () => {
    const result = await call(tools.slackSummarizeThreadTool, {
      channel: 'dev',
      ts: ts(600),
      limit: null,
      timeoutMs: null,
    });

    expect(result.messageCount).toBe(2);
    expect(result.participants).toEqual(['bob', 'jane']);
  });
});

describe('slack_daily_report', () => {
  it('should group the activity of each person across the named channels', async () => {
    const result = await call(tools.slackDailyReportTool, {
      channels: 'dev, design',
      ...NO_WINDOW,
    });

    expect(result.requestedChannels).toEqual(['dev', 'design']);
    expect(result.messageCount).toBe(8);
    expect(result.byPerson).toEqual([
      { name: 'jane', messageCount: 4, channels: ['dev', 'design'] },
      { name: 'bob', messageCount: 4, channels: ['dev', 'design'] },
    ]);
    expect(result.failures).toEqual([]);
  });

  // 권한 없는 채널 하나 때문에 보고서 전체가 비면 어디가 문제인지도 알 수 없다.
  it('should report the channels it could not read and keep the rest', async () => {
    const result = await call(tools.slackDailyReportTool, {
      channels: 'dev, nope',
      ...NO_WINDOW,
    });

    expect((result.channels as unknown as unknown[]).length).toBe(1);
    expect(result.failures).toEqual([
      { channel: 'nope', reason: expect.stringContaining('channel not found') },
    ]);
  });

  it('should fail when no channel could be read at all', async () => {
    expect(await callRaw(tools.slackDailyReportTool, { channels: 'nope', ...NO_WINDOW })).toMatch(
      /every channel failed/,
    );
  });

  it('should refuse an empty channel list', async () => {
    expect(await callRaw(tools.slackDailyReportTool, { channels: ' , ', ...NO_WINDOW })).toMatch(
      /no channel given/,
    );
  });
});

describe('slack_extract_action_items', () => {
  it('should surface the request with the keyword and the assignee it mentions', async () => {
    const result = await call(tools.slackExtractActionItemsTool, {
      channel: 'dev',
      threadTs: null,
      ...NO_WINDOW,
    });

    expect(result.scope).toBe('channel');
    const candidates = result.candidates as unknown as {
      text: string;
      matchedKeywords: string[];
      mentionedUsers: string[];
    }[];
    const request = candidates.find((candidate) => candidate.text.includes('릴리스 노트'));
    expect(request?.matchedKeywords).toEqual(expect.arrayContaining(['부탁']));
    expect(request?.mentionedUsers).toEqual(['bob']);
  });

  it('should narrow to a single thread when given one', async () => {
    const result = await call(tools.slackExtractActionItemsTool, {
      channel: 'dev',
      threadTs: ts(600),
      ...NO_WINDOW,
    });

    expect(result.scope).toBe('thread');
    expect(result.window).toBeNull();
    expect(callsTo('conversations.history')).toHaveLength(0);
  });
});

describe('slack_find_decisions', () => {
  it('should surface the message that states a decision', async () => {
    const result = await call(tools.slackFindDecisionsTool, {
      channel: 'dev',
      threadTs: null,
      ...NO_WINDOW,
    });

    const candidates = result.candidates as unknown as {
      text: string;
      matchedKeywords: string[];
    }[];
    expect(candidates).toHaveLength(1);
    expect(candidates[0].text).toBe('내일 오전 배포로 결정했습니다');
    expect(candidates[0].matchedKeywords).toEqual(expect.arrayContaining(['결정']));
  });
});

describe('slack_find_unanswered', () => {
  it('should find the question with no thread reply and no reaction', async () => {
    const result = await call(tools.slackFindUnansweredTool, {
      channel: 'dev',
      mentioning: null,
      ignoreReactions: null,
      followUpMinutes: null,
      ...NO_WINDOW,
    });

    expect(result.unansweredCount).toBe(1);
    const unanswered = result.unanswered as unknown as {
      text: string;
      followUpsInChannel: number;
    }[];
    expect(unanswered[0].text).toBe('배포 언제 하나요?');
    // 질문 뒤 60분 안에 다른 사람이 채널에 남긴 발언 — 결정 메시지 한 건.
    expect(unanswered[0].followUpsInChannel).toBe(1);
  });

  it('should keep only questions that mention the given person', async () => {
    const result = await call(tools.slackFindUnansweredTool, {
      channel: 'dev',
      mentioning: 'bob',
      ignoreReactions: null,
      followUpMinutes: null,
      ...NO_WINDOW,
    });

    expect(result.unansweredCount).toBe(0);
  });
});

describe('slack_project_status', () => {
  it('should group the window into threads and count the status signals', async () => {
    const result = await call(tools.slackProjectStatusTool, {
      channel: 'dev',
      threadTs: null,
      ...NO_WINDOW,
    });

    expect(result.threadCount).toBe(3);
    const threads = result.threads as unknown as {
      threadTs: string;
      messageCount: number;
      statusSignals: number;
    }[];
    const discussion = threads.find((thread) => thread.threadTs === ts(600));
    expect(discussion?.messageCount).toBe(2);
    expect(discussion?.statusSignals).toBe(1);
  });
});

describe('credentials', () => {
  it('should name both env vars when no token is set', async () => {
    delete process.env.SLACK_BOT_TOKEN;

    const body = await callRaw(tools.slackListChannelsTool, {
      types: null,
      limit: null,
      includeArchived: null,
      timeoutMs: null,
    });

    expect(body).toMatch(/SLACK_BOT_TOKEN/);
    expect(body).toMatch(/SLACK_USER_TOKEN/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
