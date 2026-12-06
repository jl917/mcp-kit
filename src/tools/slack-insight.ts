import { z } from 'zod';
import { defineTool, toolDef } from '@/common';
import {
  collectScope,
  findUnanswered,
  groupByThread,
  pickCandidates,
  toDigestEntry,
  KEYWORD_SETS,
  type Candidate,
  type ScopeResult,
} from '@/slack/index';
import {
  channelSchema,
  fail,
  hoursSchema,
  json,
  limitSchema,
  sinceSchema,
  threadTsSchema,
  timeoutSchema,
  untilSchema,
  windowSchema,
} from './slack-schema';

/** 채널 기간과 스레드 중 하나를 범위로 고르는 도구가 공유하는 입력. */
const scopeSchema = {
  channel: channelSchema,
  threadTs: threadTsSchema,
  limit: limitSchema,
  since: sinceSchema,
  until: untilSchema,
  hours: hoursSchema,
  timeoutMs: timeoutSchema,
};

interface ScopeInput {
  channel: string;
  threadTs: string | null;
  limit: number | null;
  since: string | null;
  until: string | null;
  hours: number | null;
  timeoutMs: number | null;
}

/** 도구 입력을 `collectScope()`의 옵션으로 바꿉니다. */
function toScopeOptions(input: ScopeInput) {
  return {
    channel: input.channel,
    threadTs: input.threadTs ?? undefined,
    limit: input.limit ?? undefined,
    since: input.since ?? undefined,
    until: input.until ?? undefined,
    hours: input.hours ?? undefined,
    timeoutMs: input.timeoutMs ?? undefined,
  };
}

/** 범위 정보를 응답 머리에 담습니다. */
function scopeHeader(scope: ScopeResult) {
  return {
    scope: scope.scope,
    channel: scope.channel,
    channelId: scope.channelId,
    window: scope.window,
    messageCount: scope.messageCount,
    participants: scope.participants,
  };
}

/** 후보 한 건을 응답에 담을 형태로 바꿉니다. */
function toCandidateEntry(candidate: Candidate) {
  return {
    ...toDigestEntry(candidate.message),
    matchedKeywords: candidate.matched,
    mentionedUsers: candidate.mentions,
  };
}

export const tools = {
  slackExtractActionItemsTool: toolDef({
    name: 'slack_extract_action_items',
    description:
      '대화에서 할 일로 읽히는 메시지를 걸린 낱말과 멘션된 담당자 후보까지 모아 JSON으로 반환하며 확정은 호출한 모델이 합니다',
    inputSchema: { ...scopeSchema },
    handler: async (input) => {
      try {
        const scope = await collectScope(toScopeOptions(input));
        const candidates = pickCandidates(scope.messages, KEYWORD_SETS.action);

        return json({
          ...scopeHeader(scope),
          keywords: KEYWORD_SETS.action,
          candidateCount: candidates.length,
          candidates: candidates.map(toCandidateEntry),
        });
      } catch (err) {
        return fail(err);
      }
    },
  }),

  slackFindDecisionsTool: toolDef({
    name: 'slack_find_decisions',
    description:
      '대화에서 의사결정으로 읽히는 메시지를 걸린 낱말과 함께 시간순으로 모아 JSON으로 반환하며 확정은 호출한 모델이 합니다',
    inputSchema: { ...scopeSchema },
    handler: async (input) => {
      try {
        const scope = await collectScope(toScopeOptions(input));
        const candidates = pickCandidates(scope.messages, KEYWORD_SETS.decision);

        return json({
          ...scopeHeader(scope),
          keywords: KEYWORD_SETS.decision,
          candidateCount: candidates.length,
          candidates: candidates.map(toCandidateEntry),
        });
      } catch (err) {
        return fail(err);
      }
    },
  }),

  slackFindUnansweredTool: toolDef({
    name: 'slack_find_unanswered',
    description:
      '스레드 답글과 리액션이 모두 없는 질문 메시지를 멘션 대상과 이후 채널 발언 수까지 모아 JSON으로 반환합니다',
    inputSchema: {
      ...windowSchema,
      mentioning: z
        .string()
        .nullable()
        .describe('이 사람을 멘션한 질문만 고릅니다. 표시 이름(@jane, jane)을 쓰고 null이면 전체'),
      ignoreReactions: z
        .boolean()
        .nullable()
        .describe(
          '리액션이 달린 질문도 미응답으로 볼지. null이면 리액션을 응답으로 보고 제외합니다',
        ),
      followUpMinutes: z
        .number()
        .nullable()
        .describe('질문 뒤 다른 사람의 채널 발언을 몇 분까지 세어 볼지. null이면 60'),
    },
    handler: async ({
      channel,
      limit,
      since,
      until,
      hours,
      timeoutMs,
      mentioning,
      ignoreReactions,
      followUpMinutes,
    }) => {
      try {
        const scope = await collectScope({
          channel,
          limit: limit ?? undefined,
          since: since ?? undefined,
          until: until ?? undefined,
          hours: hours ?? undefined,
          timeoutMs: timeoutMs ?? undefined,
        });

        const unanswered = findUnanswered(scope.messages, {
          mentioning: mentioning ?? undefined,
          ignoreReactions: ignoreReactions ?? undefined,
          followUpMinutes: followUpMinutes ?? undefined,
        });

        return json({
          ...scopeHeader(scope),
          unansweredCount: unanswered.length,
          unanswered: unanswered.map((item) => ({
            ...toDigestEntry(item.message),
            mentionedUsers: item.mentions,
            reactionCount: item.reactionCount,
            followUpsInChannel: item.followUpsInChannel,
          })),
        });
      } catch (err) {
        return fail(err);
      }
    },
  }),

  slackProjectStatusTool: toolDef({
    name: 'slack_project_status',
    description:
      '대화를 스레드 단위 주제로 묶고 진행 상황을 가리키는 낱말이 걸린 메시지를 함께 담아 JSON으로 반환합니다',
    inputSchema: { ...scopeSchema },
    handler: async (input) => {
      try {
        const scope = await collectScope(toScopeOptions(input));
        const threads = groupByThread(scope.messages);
        const candidates = pickCandidates(scope.messages, KEYWORD_SETS.status);
        const flagged = new Set(candidates.map((candidate) => candidate.message.ts));

        return json({
          ...scopeHeader(scope),
          keywords: KEYWORD_SETS.status,
          threadCount: threads.length,
          threads: threads.map((thread) => ({
            threadTs: thread.threadTs,
            messageCount: thread.messageCount,
            participants: thread.participants,
            lastActivity: thread.lastActivity,
            statusSignals: thread.messages.filter((message) => flagged.has(message.ts)).length,
            messages: thread.messages.map(toDigestEntry),
          })),
        });
      } catch (err) {
        return fail(err);
      }
    },
  }),
};

export const slackExtractActionItemsTool = defineTool(tools.slackExtractActionItemsTool);
export const slackFindDecisionsTool = defineTool(tools.slackFindDecisionsTool);
export const slackFindUnansweredTool = defineTool(tools.slackFindUnansweredTool);
export const slackProjectStatusTool = defineTool(tools.slackProjectStatusTool);
