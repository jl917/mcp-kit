import { describe, expect, it } from '@rstest/core';
import {
  extractMentions,
  findUnanswered,
  groupByThread,
  isQuestion,
  matchKeywords,
  pickCandidates,
  summarizeParticipants,
  KEYWORD_SETS,
} from './analyze';
import { toMessageRecord } from './normalize';
import type { MessageRecord, SlackRawMessage } from './types';

/** 2026-12-06T04:00:00Z 를 기준으로 초를 더해 메시지를 만든다. */
const BASE_SECONDS = 1796529600;

function message(overrides: Partial<SlackRawMessage> & { offset?: number } = {}): MessageRecord {
  const { offset = 0, ...raw } = overrides;
  return toMessageRecord({
    ts: `${BASE_SECONDS + offset}.000000`,
    user: 'U1',
    text: 'hello',
    ...raw,
  });
}

describe('isQuestion()', () => {
  it('should treat any question mark as a question', () => {
    expect(isQuestion('배포 언제 하나?')).toBe(true);
    expect(isQuestion('Ready？')).toBe(true);
  });

  // 한국어 메시지는 물음표를 빼고 끝나는 경우가 많아, 어미도 함께 본다.
  it('should read Korean interrogative endings without a question mark', () => {
    expect(isQuestion('내일 배포 가능할까요')).toBe(true);
    expect(isQuestion('이거 확인해 주시나요')).toBe(true);
    expect(isQuestion('지금 진행 중인가요')).toBe(true);
  });

  it('should read an English question opener', () => {
    expect(isQuestion('when is the release')).toBe(true);
    expect(isQuestion('Can someone review this')).toBe(true);
  });

  it('should leave a plain statement alone', () => {
    expect(isQuestion('배포 완료했습니다')).toBe(false);
    expect(isQuestion('the release shipped')).toBe(false);
    expect(isQuestion('   ')).toBe(false);
  });
});

describe('matchKeywords()', () => {
  it('should collect the keywords that appear, ignoring case', () => {
    expect(matchKeywords('TODO: 확인 부탁', KEYWORD_SETS.action)).toEqual(
      expect.arrayContaining(['부탁', '확인', 'todo']),
    );
  });

  it('should return nothing when none appear', () => {
    expect(matchKeywords('좋은 아침', KEYWORD_SETS.decision)).toEqual([]);
  });
});

describe('extractMentions()', () => {
  it('should collect mentioned names', () => {
    expect(extractMentions('@jane 와 @bob 확인 부탁')).toEqual(['jane', 'bob']);
  });

  // @here 같은 방송 멘션은 담당자가 아니다.
  it('should drop broadcast mentions', () => {
    expect(extractMentions('@here 공지합니다 @channel')).toEqual([]);
  });

  it('should stop a name at punctuation', () => {
    expect(extractMentions('@jane, 확인해 주세요')).toEqual(['jane']);
  });
});

describe('pickCandidates()', () => {
  it('should keep only messages a keyword hits, with the reason attached', () => {
    const messages = [
      message({ text: '@bob 배포 확인 부탁해요', offset: 0 }),
      message({ text: '좋은 아침입니다', offset: 60 }),
    ];

    const candidates = pickCandidates(messages, KEYWORD_SETS.action);

    expect(candidates).toHaveLength(1);
    expect(candidates[0].matched).toEqual(expect.arrayContaining(['확인', '부탁']));
    expect(candidates[0].mentions).toEqual(['bob']);
  });
});

describe('summarizeParticipants()', () => {
  it('should count messages per person, busiest first', () => {
    const names = new Map([
      ['U1', 'jane'],
      ['U2', 'bob'],
    ]);
    const messages = [
      toMessageRecord({ ts: '1.0', user: 'U2', text: 'a' }, names),
      toMessageRecord({ ts: '2.0', user: 'U1', text: 'b' }, names),
      toMessageRecord({ ts: '3.0', user: 'U1', text: 'c' }, names),
    ];

    expect(summarizeParticipants(messages)).toEqual([
      { id: 'U1', name: 'jane', messageCount: 2 },
      { id: 'U2', name: 'bob', messageCount: 1 },
    ]);
  });

  it('should return nothing for no messages', () => {
    expect(summarizeParticipants([])).toEqual([]);
  });
});

describe('findUnanswered()', () => {
  it('should keep a question with no reply and no reaction', () => {
    const found = findUnanswered([message({ text: '배포 언제 하나요?' })]);

    expect(found).toHaveLength(1);
    expect(found[0].message.text).toBe('배포 언제 하나요?');
    expect(found[0].followUpsInChannel).toBe(0);
  });

  it('should drop a question that already has thread replies', () => {
    expect(findUnanswered([message({ text: '가능할까요?', reply_count: 2 })])).toEqual([]);
  });

  // 리액션은 가벼운 확인 표시로 쓰이므로 기본적으로 응답으로 본다.
  it('should treat a reaction as an answer unless told otherwise', () => {
    const reacted = message({
      text: '확인 부탁드려요?',
      reactions: [{ name: 'eyes', count: 1 }],
    });

    expect(findUnanswered([reacted])).toEqual([]);
    expect(findUnanswered([reacted], { ignoreReactions: true })).toHaveLength(1);
  });

  it('should skip messages that are not questions and replies inside a thread', () => {
    const messages = [
      message({ text: '배포 완료', offset: 0 }),
      message({ text: '이게 맞나요?', thread_ts: `${BASE_SECONDS}.000000`, offset: 60 }),
    ];

    expect(findUnanswered(messages)).toEqual([]);
  });

  it('should keep only questions that mention the given person', () => {
    const messages = [
      message({ text: '@jane 확인 가능할까요?', offset: 0 }),
      message({ text: '@bob 확인 가능할까요?', offset: 60 }),
    ];

    const found = findUnanswered(messages, { mentioning: '@jane' });

    expect(found).toHaveLength(1);
    expect(found[0].mentions).toEqual(['jane']);
  });

  // 스레드가 아니라 채널에서 바로 답하는 팀도 있어, 뒤따르는 발언 수를 세어 둔다.
  it('should count later channel messages from other people', () => {
    const messages = [
      message({ text: '배포 언제 하나요?', offset: 0 }),
      message({ text: '내일 오전입니다', user: 'U2', offset: 300 }),
      message({ text: '늦게 올린 말', user: 'U2', offset: 7200 }),
    ];

    const found = findUnanswered(messages, { followUpMinutes: 60 });

    expect(found).toHaveLength(1);
    expect(found[0].followUpsInChannel).toBe(1);
  });

  it('should not count the asker own later messages as follow-ups', () => {
    const messages = [
      message({ text: '배포 언제 하나요?', offset: 0 }),
      message({ text: '아 찾았습니다', offset: 120 }),
    ];

    expect(findUnanswered(messages)[0].followUpsInChannel).toBe(0);
  });
});

describe('groupByThread()', () => {
  it('should group replies under their parent and keep standalone messages apart', () => {
    const parentTs = `${BASE_SECONDS}.000000`;
    const messages = [
      message({ text: '논의 시작', offset: 0 }),
      message({ text: '답글 1', thread_ts: parentTs, offset: 60 }),
      message({ text: '답글 2', thread_ts: parentTs, user: 'U2', offset: 120 }),
      message({ text: '다른 주제', offset: 600 }),
    ];

    const groups = groupByThread(messages);

    expect(groups).toHaveLength(2);
    const thread = groups.find((group) => group.threadTs === parentTs);
    expect(thread?.messageCount).toBe(3);
    expect(thread?.participants).toEqual(['U1', 'U2']);
  });

  // 최근 활동이 늦은 주제부터 봐야 "지금 어떻게 돌아가는지"가 먼저 읽힌다.
  it('should sort the most recently active group first', () => {
    const groups = groupByThread([
      message({ text: '오래된 주제', offset: 0 }),
      message({ text: '최근 주제', offset: 3600 }),
    ]);

    expect(groups[0].messages[0].text).toBe('최근 주제');
  });

  it('should return nothing for no messages', () => {
    expect(groupByThread([])).toEqual([]);
  });
});
