import type { MessageRecord } from './types';

/**
 * 물음표 없이도 질문으로 읽히는 한국어 종결 어미.
 *
 * 한국어 메시지는 물음표를 빼고 "확인 부탁드려요", "언제 배포하나요" 처럼 끝나는
 * 경우가 많아, 물음표만 보면 질문의 절반을 놓칩니다. 넓게 잡으면 평서문이 섞이므로
 * 의문으로만 쓰이는 어미로 좁혔습니다.
 */
const KOREAN_QUESTION_ENDINGS =
  /(나요|까요|ㄹ까요|일까요|인가요|있나요|없나요|어떤가요|어떠세요|어때요|맞나요|맞죠|가능할까요|될까요|할까요|주실까요|주시나요|뭔가요|언제인가요)\s*[?？!]*\s*$/;

/** 영어 질문을 여는 낱말. 문장 앞에 올 때만 봅니다. */
const ENGLISH_QUESTION_OPENERS =
  /^(who|what|when|where|why|how|which|can|could|should|would|will|is|are|do|does|did|any)\b/i;

/**
 * 메시지가 질문인지 추정합니다.
 *
 * 추정이라는 점이 중요합니다 — 이 결과는 "확실한 질문"이 아니라 "모델이 확인해 볼
 * 후보"입니다. 도구는 판단을 대신하지 않고 후보와 근거를 함께 돌려줍니다.
 */
export function isQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/[?？]/.test(trimmed)) return true;
  if (KOREAN_QUESTION_ENDINGS.test(trimmed)) return true;
  return ENGLISH_QUESTION_OPENERS.test(trimmed);
}

/**
 * 후보를 고를 때 쓰는 낱말 묶음.
 *
 * 분류를 여기서 끝내지 않습니다. 낱말이 걸린 메시지를 "볼 만한 것"으로 표시해
 * 모델에게 넘기고, 무엇이 실제 할 일이고 결정인지는 모델이 문맥을 보고 정합니다.
 */
export const KEYWORD_SETS = {
  action: [
    '해야',
    '해주세요',
    '해 주세요',
    '부탁',
    '처리',
    '진행',
    '준비',
    '확인',
    '검토',
    '수정',
    '작업',
    '맡아',
    '담당',
    '언제까지',
    '마감',
    '기한',
    'todo',
    'to-do',
    'action item',
    'assign',
    'deadline',
    'due',
    'follow up',
  ],
  decision: [
    '결정',
    '확정',
    '합의',
    '정했',
    '정합니다',
    '하기로',
    '가기로',
    '결론',
    '승인',
    '채택',
    '반영하기로',
    '최종',
    'decided',
    'decision',
    'agreed',
    'approved',
    'conclusion',
    'final',
    "let's go with",
  ],
  status: [
    '완료',
    '끝났',
    '배포',
    '릴리스',
    '릴리즈',
    '진행중',
    '진행 중',
    '시작',
    '지연',
    '막힘',
    '블로커',
    '이슈',
    '장애',
    '대기',
    '리뷰',
    '머지',
    'done',
    'shipped',
    'deployed',
    'released',
    'blocked',
    'blocker',
    'in progress',
    'wip',
    'delayed',
    'merged',
  ],
} as const;

export type KeywordSet = keyof typeof KEYWORD_SETS;

/** 메시지에서 걸린 낱말을 모읍니다. 대소문자는 무시합니다. */
export function matchKeywords(text: string, keywords: readonly string[]): string[] {
  const haystack = text.toLowerCase();
  return keywords.filter((keyword) => haystack.includes(keyword.toLowerCase()));
}

/** 낱말이 걸린 메시지와 걸린 낱말을 함께 담은 후보. */
export interface Candidate {
  message: MessageRecord;
  matched: string[];
  /** 메시지가 멘션한 사용자 이름. 담당자 후보로 씁니다. */
  mentions: string[];
}

/** 본문에서 `@이름` 멘션을 꺼냅니다. `renderText()`가 이미 이름으로 바꿔 둔 상태입니다. */
export function extractMentions(text: string): string[] {
  return [...text.matchAll(/@([^\s,.!?:;()[\]]+)/g)]
    .map((match) => match[1])
    .filter((name) => !['here', 'channel', 'everyone', 'group'].includes(name));
}

/**
 * 낱말이 걸린 메시지를 후보로 추립니다.
 *
 * 걸린 낱말을 함께 돌려주는 이유는, 모델이 왜 이 메시지가 올라왔는지 보고 잘못
 * 걸린 것을 버릴 수 있어야 하기 때문입니다.
 */
export function pickCandidates(
  messages: readonly MessageRecord[],
  keywords: readonly string[],
): Candidate[] {
  const candidates: Candidate[] = [];

  for (const message of messages) {
    const matched = matchKeywords(message.text, keywords);
    if (matched.length === 0) continue;
    candidates.push({ message, matched, mentions: extractMentions(message.text) });
  }

  return candidates;
}

/** 사람별 발언 수. */
export interface Participant {
  id: string | null;
  name: string;
  messageCount: number;
}

/** 발언 수가 많은 사람부터 정렬해 돌려줍니다. */
export function summarizeParticipants(messages: readonly MessageRecord[]): Participant[] {
  const byName = new Map<string, Participant>();

  for (const message of messages) {
    const existing = byName.get(message.userName);
    if (existing) {
      existing.messageCount += 1;
      continue;
    }
    byName.set(message.userName, {
      id: message.user,
      name: message.userName,
      messageCount: 1,
    });
  }

  return [...byName.values()].sort((left, right) => right.messageCount - left.messageCount);
}

/** 미응답 후보를 고르는 입력. */
export interface UnansweredOptions {
  /** 이 사람을 멘션한 질문만 고릅니다. 이름 또는 `null` */
  mentioning?: string;
  /** 리액션이 달린 질문도 미응답으로 볼지. 기본값은 `false`(응답으로 봄)입니다. */
  ignoreReactions?: boolean;
  /** 뒤따르는 채널 발언을 몇 분까지 세어 볼지. 기본값은 60입니다. */
  followUpMinutes?: number;
}

/** 미응답 후보 한 건. */
export interface Unanswered {
  message: MessageRecord;
  mentions: string[];
  reactionCount: number;
  /**
   * 질문 뒤 `followUpMinutes` 안에 다른 사람이 채널에 남긴 발언 수.
   *
   * 스레드가 아니라 채널에서 바로 답하는 팀도 있어, 0이 아니면 답이 이미 달렸을 수
   * 있습니다. 모델이 그 발언들을 보고 판단하도록 수만 알려 줍니다.
   */
  followUpsInChannel: number;
}

/**
 * 답이 달리지 않은 질문 후보를 고릅니다.
 *
 * 기준은 세 가지입니다 — 스레드 부모(또는 단독) 메시지이고, 질문으로 읽히고,
 * 스레드 답글이 없습니다. 리액션은 가벼운 확인 표시로 쓰이므로 기본적으로 응답으로
 * 봅니다.
 */
export function findUnanswered(
  messages: readonly MessageRecord[],
  options: UnansweredOptions = {},
): Unanswered[] {
  const followUpMs = (options.followUpMinutes ?? 60) * 60 * 1000;
  const mentioning = options.mentioning?.trim().replace(/^@/, '').toLowerCase();
  const found: Unanswered[] = [];

  for (const message of messages) {
    if (message.threadTs) continue;
    if (message.replyCount > 0) continue;
    if (!isQuestion(message.text)) continue;

    const reactionCount = message.reactions.reduce((sum, reaction) => sum + reaction.count, 0);
    if (!options.ignoreReactions && reactionCount > 0) continue;

    const mentions = extractMentions(message.text);
    if (mentioning && !mentions.some((name) => name.toLowerCase() === mentioning)) continue;

    const askedAt = Number.parseFloat(message.ts) * 1000;
    const followUpsInChannel = messages.filter((other) => {
      if (other.ts === message.ts || other.threadTs) return false;
      const at = Number.parseFloat(other.ts) * 1000;
      return at > askedAt && at - askedAt <= followUpMs && other.userName !== message.userName;
    }).length;

    found.push({ message, mentions, reactionCount, followUpsInChannel });
  }

  return found;
}

/** 스레드 하나로 묶인 메시지. */
export interface ThreadGroup {
  /** 스레드 부모의 `ts`. 스레드가 아닌 단독 메시지는 자기 `ts`입니다. */
  threadTs: string;
  messageCount: number;
  participants: string[];
  /** 가장 최근 발언 시각. */
  lastActivity: string;
  messages: MessageRecord[];
}

/**
 * 메시지를 스레드 단위로 묶습니다.
 *
 * 프로젝트 진행 상황은 보통 스레드 하나가 주제 하나에 대응하므로, 흐름을 주제별로
 * 끊어 주면 모델이 건별 상태를 가릅니다. 최근 활동이 늦은 묶음부터 정렬합니다.
 */
export function groupByThread(messages: readonly MessageRecord[]): ThreadGroup[] {
  const groups = new Map<string, MessageRecord[]>();

  for (const message of messages) {
    const key = message.threadTs ?? message.ts;
    const bucket = groups.get(key);
    if (bucket) bucket.push(message);
    else groups.set(key, [message]);
  }

  return [...groups.entries()]
    .map(([threadTs, grouped]) => ({
      threadTs,
      messageCount: grouped.length,
      participants: [...new Set(grouped.map((message) => message.userName))],
      lastActivity: grouped.reduce(
        (latest, message) => (message.time > latest ? message.time : latest),
        grouped[0].time,
      ),
      messages: grouped,
    }))
    .sort((left, right) => right.lastActivity.localeCompare(left.lastActivity));
}
