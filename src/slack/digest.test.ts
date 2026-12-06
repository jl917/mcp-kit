import { describe, expect, it } from '@rstest/core';
import { parseChannelList, summarizeByPerson, toDigestEntry, type ChannelDigest } from './digest';
import { toMessageRecord } from './normalize';

describe('toDigestEntry()', () => {
  const base = { ts: '1796529600.000000', user: 'U1', text: 'hello' };

  // 한 번에 수백 줄이 나가는 자리라, 빈 항목을 달아 보내면 모델이 읽을 양만 늘어난다.
  it('should leave out the fields that carry nothing', () => {
    expect(toDigestEntry(toMessageRecord(base))).toEqual({
      ts: '1796529600.000000',
      time: '2026-12-06T04:00:00.000Z',
      user: 'U1',
      text: 'hello',
    });
  });

  it('should carry the fields that do have a value', () => {
    const entry = toDigestEntry(
      toMessageRecord({
        ...base,
        thread_ts: '1796529000.000000',
        reply_count: 2,
        reactions: [
          { name: 'thumbsup', count: 3 },
          { name: 'eyes', count: 1 },
        ],
        files: [{ name: 'plan.pdf' }],
        permalink: 'https://team.slack.com/archives/C1/p1796529600000000',
      }),
    );

    expect(entry.threadTs).toBe('1796529000.000000');
    expect(entry.replyCount).toBe(2);
    expect(entry.reactions).toBe('thumbsup:3, eyes:1');
    expect(entry.files).toEqual(['plan.pdf']);
    expect(entry.permalink).toBe('https://team.slack.com/archives/C1/p1796529600000000');
  });
});

describe('parseChannelList()', () => {
  it('should split on commas and trim each name', () => {
    expect(parseChannelList('dev, design ,C0123ABCD')).toEqual(['dev', 'design', 'C0123ABCD']);
  });

  it('should drop blank and duplicate entries', () => {
    expect(parseChannelList('dev,,dev, ,design')).toEqual(['dev', 'design']);
  });

  it('should return nothing for an empty value', () => {
    expect(parseChannelList('   ')).toEqual([]);
  });
});

describe('summarizeByPerson()', () => {
  function digest(channel: string, participants: ChannelDigest['participants']): ChannelDigest {
    return {
      channel,
      channelId: `C-${channel}`,
      window: { since: null, until: null },
      messageCount: participants.reduce((sum, person) => sum + person.messageCount, 0),
      hasMore: false,
      participants,
      threadCount: 0,
      messages: [],
    };
  }

  // 일일 보고서는 채널이 아니라 사람을 기준으로 읽힌다.
  it('should add a person counts across channels and list where they spoke', () => {
    const report = summarizeByPerson([
      digest('dev', [
        { id: 'U1', name: 'jane', messageCount: 4 },
        { id: 'U2', name: 'bob', messageCount: 1 },
      ]),
      digest('design', [{ id: 'U1', name: 'jane', messageCount: 2 }]),
    ]);

    expect(report).toEqual([
      { name: 'jane', messageCount: 6, channels: ['dev', 'design'] },
      { name: 'bob', messageCount: 1, channels: ['dev'] },
    ]);
  });

  it('should return nothing when no channel had activity', () => {
    expect(summarizeByPerson([digest('dev', [])])).toEqual([]);
  });
});
