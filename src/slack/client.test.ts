import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { authHeaders, endpointUrl, requireToken, resolveAuth, slackGet, slackPost } from './client';
import { SLACK_ENV_KEYS } from './types';

const NO_ENV = {} as NodeJS.ProcessEnv;
const BOT: { botToken: string } = { botToken: 'xoxb-bot' };

/** Slack 응답 하나를 만든다. 봉투만 바꿔 끼우면 실패 경로도 같은 틀로 검증된다. */
function slackResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

const fetchMock = rs.fn<typeof fetch>();
const realFetch = globalThis.fetch;

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

/** 마지막 호출의 주소와 옵션을 꺼낸다. */
function lastCall(): { url: string; init: RequestInit } {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
  return { url, init };
}

function headerOf(init: RequestInit, name: string): string | undefined {
  return (init.headers as Record<string, string>)[name];
}

describe('resolveAuth()', () => {
  it('should read both token forms from the environment', () => {
    expect(
      resolveAuth({ SLACK_BOT_TOKEN: 'xoxb-a', SLACK_USER_TOKEN: 'xoxp-b' } as NodeJS.ProcessEnv),
    ).toEqual({ botToken: 'xoxb-a', userToken: 'xoxp-b' });
  });

  it('should trim values and treat blank ones as missing', () => {
    expect(
      resolveAuth({ SLACK_BOT_TOKEN: '  xoxb-a  ', SLACK_USER_TOKEN: '   ' } as NodeJS.ProcessEnv),
    ).toEqual({ botToken: 'xoxb-a', userToken: undefined });
  });

  it('should report no credential when the environment has none', () => {
    expect(resolveAuth(NO_ENV)).toEqual({ botToken: undefined, userToken: undefined });
  });

  it('should name both accepted env vars', () => {
    expect([...SLACK_ENV_KEYS]).toEqual(['SLACK_BOT_TOKEN', 'SLACK_USER_TOKEN']);
  });
});

describe('requireToken()', () => {
  it('should take the bot token by default', () => {
    expect(requireToken({ botToken: 'xoxb-a', userToken: 'xoxp-b' })).toBe('xoxb-a');
  });

  it('should take the user token when asked for one', () => {
    expect(requireToken({ botToken: 'xoxb-a', userToken: 'xoxp-b' }, 'user')).toBe('xoxp-b');
  });

  // 종류를 가리는 메서드에 엉뚱한 토큰이 가면 Slack이 not_allowed_token_type을 돌려준다.
  // 여기서 막지 않고 넘기는 쪽이 오류 코드를 그대로 보여 준다.
  it('should fall back to the other kind when the preferred one is absent', () => {
    expect(requireToken({ userToken: 'xoxp-b' })).toBe('xoxp-b');
    expect(requireToken(BOT, 'user')).toBe('xoxb-bot');
  });

  it('should fail with a message naming both env vars when no token is set', () => {
    expect(() => requireToken({})).toThrow(/SLACK_BOT_TOKEN/);
    expect(() => requireToken({})).toThrow(/SLACK_USER_TOKEN/);
  });
});

describe('endpointUrl()', () => {
  it('should put the method name under the Web API base', () => {
    expect(endpointUrl('auth.test')).toBe('https://slack.com/api/auth.test');
  });

  it('should drop undefined and blank parameters', () => {
    expect(
      endpointUrl('conversations.history', { channel: 'C1', cursor: '', limit: undefined }),
    ).toBe('https://slack.com/api/conversations.history?channel=C1');
  });

  // URLSearchParams는 폼 인코딩을 쓰므로 공백이 `%20`이 아니라 `+`로 나간다.
  // Slack은 쿼리 문자열에서 둘을 같게 읽으므로 그대로 둔다.
  it('should encode parameter values', () => {
    const query = new URLSearchParams({ query: '배포 공지' }).toString();
    expect(query).toBe('query=%EB%B0%B0%ED%8F%AC+%EA%B3%B5%EC%A7%80');
    expect(endpointUrl('search.messages', { query: '배포 공지' })).toBe(
      `https://slack.com/api/search.messages?${query}`,
    );
  });

  it('should stringify non-string parameters', () => {
    expect(endpointUrl('conversations.list', { limit: 200, exclude_archived: true })).toBe(
      'https://slack.com/api/conversations.list?limit=200&exclude_archived=true',
    );
  });
});

describe('authHeaders()', () => {
  it('should send the token as a bearer header', () => {
    expect(authHeaders('xoxb-a')).toEqual({
      authorization: 'Bearer xoxb-a',
      accept: 'application/json',
    });
  });

  // charset을 적지 않으면 Slack이 missing_charset 경고를 단다.
  it('should declare the charset when the body is JSON', () => {
    expect(authHeaders('xoxb-a', true)['content-type']).toBe('application/json; charset=utf-8');
  });
});

describe('slackGet()', () => {
  it('should call the method with the bearer token and return the body', async () => {
    fetchMock.mockResolvedValue(slackResponse({ ok: true, channels: [{ id: 'C1' }] }));

    const body = await slackGet<{ ok: boolean; channels: { id: string }[] }>(
      'conversations.list',
      { limit: 2 },
      5000,
      BOT,
    );

    expect(body.channels).toEqual([{ id: 'C1' }]);
    const { url, init } = lastCall();
    expect(url).toBe('https://slack.com/api/conversations.list?limit=2');
    expect(init.method).toBe('GET');
    expect(headerOf(init, 'authorization')).toBe('Bearer xoxb-bot');
  });

  // Slack은 애플리케이션 수준의 실패도 HTTP 200으로 돌려주고 ok: false로만 알린다.
  it('should surface the Slack error code when the envelope is not ok', async () => {
    fetchMock.mockResolvedValue(slackResponse({ ok: false, error: 'channel_not_found' }));

    await expect(slackGet('conversations.history', { channel: 'C9' }, 5000, BOT)).rejects.toThrow(
      /conversations\.history: channel_not_found/,
    );
  });

  it('should report unknown_error when a failed envelope carries no code', async () => {
    fetchMock.mockResolvedValue(slackResponse({ ok: false }));

    await expect(slackGet('auth.test', {}, 5000, BOT)).rejects.toThrow(/unknown_error/);
  });

  it('should report how long to wait when rate limited', async () => {
    fetchMock.mockResolvedValue(
      new Response('', { status: 429, headers: { 'retry-after': '30' } }),
    );

    await expect(slackGet('conversations.history', {}, 5000, BOT)).rejects.toThrow(
      /rate limited conversations\.history — retry after 30s/,
    );
  });

  it('should report the status when the response is not 2xx', async () => {
    fetchMock.mockResolvedValue(
      new Response('', { status: 503, statusText: 'Service Unavailable' }),
    );

    await expect(slackGet('auth.test', {}, 5000, BOT)).rejects.toThrow(/responded 503/);
  });

  it('should name the method when the request itself fails', async () => {
    fetchMock.mockRejectedValue(new Error('The operation was aborted due to timeout'));

    await expect(slackGet('auth.test', {}, 5000, BOT)).rejects.toThrow(
      /Slack request failed for auth\.test: The operation was aborted due to timeout/,
    );
  });

  it('should fail on a body that is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('<html>nope</html>', { status: 200 }));

    await expect(slackGet('auth.test', {}, 5000, BOT)).rejects.toThrow(/non-JSON body/);
  });

  it('should fail before making a request when no token is set', async () => {
    await expect(slackGet('auth.test', {}, 5000, {})).rejects.toThrow(/SLACK_BOT_TOKEN/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('slackPost()', () => {
  it('should send the body as JSON and drop undefined fields', async () => {
    fetchMock.mockResolvedValue(slackResponse({ ok: true, ts: '1700000000.000100' }));

    await slackPost(
      'chat.postMessage',
      { channel: 'C1', text: 'hi', thread_ts: undefined },
      5000,
      BOT,
    );

    const { url, init } = lastCall();
    expect(url).toBe('https://slack.com/api/chat.postMessage');
    expect(init.method).toBe('POST');
    expect(headerOf(init, 'content-type')).toBe('application/json; charset=utf-8');
    expect(JSON.parse(init.body as string)).toEqual({ channel: 'C1', text: 'hi' });
  });

  it('should keep falsy values that are not undefined', async () => {
    fetchMock.mockResolvedValue(slackResponse({ ok: true }));

    await slackPost(
      'chat.postMessage',
      { channel: 'C1', unfurl_links: false, reply_broadcast: null },
      5000,
      BOT,
    );

    expect(JSON.parse(lastCall().init.body as string)).toEqual({
      channel: 'C1',
      unfurl_links: false,
      reply_broadcast: null,
    });
  });

  it('should use the user token when asked for one', async () => {
    fetchMock.mockResolvedValue(slackResponse({ ok: true }));

    await slackPost(
      'chat.postMessage',
      {},
      5000,
      { botToken: 'xoxb-a', userToken: 'xoxp-b' },
      'user',
    );

    expect(headerOf(lastCall().init, 'authorization')).toBe('Bearer xoxp-b');
  });
});
