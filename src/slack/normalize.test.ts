import { describe, expect, it } from '@rstest/core';
import {
  dateToTs,
  displayName,
  renderText,
  toChannelSummary,
  toMessageRecord,
  toUserSummary,
  tsToIso,
} from './normalize';
import type { SlackRawMessage, SlackRawUser } from './types';

describe('tsToIso()', () => {
  it('should read a Slack ts as epoch seconds', () => {
    expect(tsToIso('1796529600.001200')).toBe('2026-12-06T04:00:00.001Z');
  });

  // 정리 과정이 원본을 잃지 않아야 한다 — 읽을 수 없으면 그대로 돌려준다.
  it('should pass through a value it cannot read', () => {
    expect(tsToIso('not-a-ts')).toBe('not-a-ts');
  });
});

describe('dateToTs()', () => {
  it('should write epoch seconds with six decimals', () => {
    expect(dateToTs(new Date('2026-12-06T04:00:00.000Z'))).toBe('1796529600.000000');
  });
});

describe('displayName()', () => {
  it('should prefer the display name, then the real name, then the account name', () => {
    expect(displayName({ id: 'U1', name: 'acct', profile: { display_name: 'Jane' } })).toBe('Jane');
    expect(displayName({ id: 'U1', name: 'acct', profile: { real_name: 'Jane Roe' } })).toBe(
      'Jane Roe',
    );
    expect(displayName({ id: 'U1', name: 'acct' })).toBe('acct');
  });

  it('should fall back to the id when the account has no name at all', () => {
    expect(displayName({ id: 'U1' })).toBe('U1');
    // 빈 문자열은 이름이 없는 것으로 본다.
    expect(displayName({ id: 'U1', profile: { display_name: '  ' } })).toBe('U1');
  });
});

describe('renderText()', () => {
  const names = new Map([
    ['U1', 'jane'],
    ['U2', 'bob'],
  ]);

  it('should turn user mentions into names it knows', () => {
    expect(renderText('<@U1> 확인 부탁해요', names)).toBe('@jane 확인 부탁해요');
  });

  // 이름을 모르는 id는 꺾쇠만 벗겨 남긴다. 그래야 누구인지 추적할 수 있다.
  it('should keep an unknown id visible', () => {
    expect(renderText('<@U9> 님', names)).toBe('@U9 님');
  });

  it('should read the label Slack attaches to a mention', () => {
    expect(renderText('<@U2|bob> 안녕', names)).toBe('@bob 안녕');
  });

  it('should render channel mentions', () => {
    expect(renderText('<#C1|dev>에서 논의', names)).toBe('#dev에서 논의');
    expect(renderText('<#C1>에서 논의', names)).toBe('#C1에서 논의');
  });

  it('should render broadcast and group mentions', () => {
    expect(renderText('<!here> 공지', names)).toBe('@here 공지');
    expect(renderText('<!subteam^S1|@backend> 확인', names)).toBe('@backend 확인');
  });

  it('should keep both the label and the address of a link', () => {
    expect(renderText('<https://example.com|배포 문서> 참고', names)).toBe(
      '배포 문서 (https://example.com) 참고',
    );
    expect(renderText('<https://example.com>', names)).toBe('https://example.com');
  });

  it('should decode the HTML entities Slack escapes', () => {
    expect(renderText('a &lt; b &amp;&amp; c &gt; d')).toBe('a < b && c > d');
  });

  it('should work with no name table at all', () => {
    expect(renderText('<@U1> hi')).toBe('@U1 hi');
  });
});

describe('toMessageRecord()', () => {
  const names = new Map([['U1', 'jane']]);

  function raw(overrides: Partial<SlackRawMessage> = {}): SlackRawMessage {
    return { ts: '1796529600.001200', user: 'U1', text: 'hello', ...overrides };
  }

  it('should carry the sender, time, and rendered body', () => {
    const record = toMessageRecord(raw({ text: '<@U1> 배포 확인' }), names);

    expect(record.user).toBe('U1');
    expect(record.userName).toBe('jane');
    expect(record.text).toBe('@jane 배포 확인');
    expect(record.time).toBe('2026-12-06T04:00:00.001Z');
  });

  // Slack은 부모 메시지에도 thread_ts를 ts와 같은 값으로 달아 준다. 그것까지
  // threadTs로 남기면 "스레드에 속한 답글"과 구분되지 않는다.
  it('should treat a parent message as not belonging to a thread', () => {
    const parent = toMessageRecord(raw({ thread_ts: '1796529600.001200', reply_count: 3 }), names);
    expect(parent.threadTs).toBeNull();
    expect(parent.replyCount).toBe(3);

    const reply = toMessageRecord(raw({ ts: '1796529700.000100', thread_ts: '1796529600.001200' }));
    expect(reply.threadTs).toBe('1796529600.001200');
  });

  it('should name a bot sender when there is no user id', () => {
    expect(toMessageRecord(raw({ user: undefined, username: 'deploy-bot' })).userName).toBe(
      'deploy-bot',
    );
    expect(toMessageRecord(raw({ user: undefined, bot_id: 'B1' })).userName).toBe('B1');
    expect(toMessageRecord(raw({ user: undefined })).userName).toBe('unknown');
  });

  it('should flatten reactions and files', () => {
    const record = toMessageRecord(
      raw({
        reactions: [{ name: 'thumbsup', count: 2, users: ['U1', 'U2'] }, { count: 1 }],
        files: [{ name: 'plan.pdf' }, { filetype: 'png' }, {}],
      }),
      names,
    );

    expect(record.reactions).toEqual([
      { name: 'thumbsup', count: 2 },
      { name: 'unknown', count: 1 },
    ]);
    expect(record.files).toEqual(['plan.pdf', 'png', 'file']);
  });

  it('should default the empty cases', () => {
    const record = toMessageRecord({ ts: '1733452800.000000' });

    expect(record.text).toBe('');
    expect(record.replyCount).toBe(0);
    expect(record.reactions).toEqual([]);
    expect(record.files).toEqual([]);
    expect(record.permalink).toBeNull();
    expect(record.subtype).toBeNull();
  });
});

describe('toChannelSummary()', () => {
  it('should carry the fields a caller picks a channel by', () => {
    expect(
      toChannelSummary({
        id: 'C1',
        name: 'dev',
        is_private: true,
        is_member: true,
        num_members: 12,
        topic: { value: ' 배포 ' },
        purpose: { value: '' },
      }),
    ).toEqual({
      id: 'C1',
      name: 'dev',
      isPrivate: true,
      isArchived: false,
      isMember: true,
      memberCount: 12,
      topic: '배포',
      purpose: '',
    });
  });

  it('should name a direct message that has no channel name', () => {
    expect(toChannelSummary({ id: 'D1', is_im: true }).name).toBe('direct-message');
    expect(toChannelSummary({ id: 'C9' }).name).toBe('C9');
  });
});

describe('toUserSummary()', () => {
  it('should carry the profile fields the tools report', () => {
    const user: SlackRawUser = {
      id: 'U1',
      name: 'jane',
      real_name: 'Jane Roe',
      is_bot: false,
      tz: 'Asia/Seoul',
      profile: { display_name: 'jane', title: 'Engineer', status_text: '회의 중' },
    };

    expect(toUserSummary(user)).toEqual({
      id: 'U1',
      name: 'jane',
      realName: 'Jane Roe',
      title: 'Engineer',
      statusText: '회의 중',
      isBot: false,
      isDeleted: false,
      timezone: 'Asia/Seoul',
    });
  });

  it('should default the empty cases', () => {
    expect(toUserSummary({ id: 'U1' })).toEqual({
      id: 'U1',
      name: 'U1',
      realName: '',
      title: '',
      statusText: '',
      isBot: false,
      isDeleted: false,
      timezone: null,
    });
  });
});
