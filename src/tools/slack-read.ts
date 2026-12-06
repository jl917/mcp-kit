import { defineTool, toolDef } from '@/common';
import {
  fetchChannels,
  fetchHistory,
  fetchThread,
  fetchUserSummary,
  searchMessages,
  toChannelSummary,
  toDigestEntry,
} from '@/slack/index';
import { z } from 'zod';
import {
  channelLimitSchema,
  channelSchema,
  channelTypesSchema,
  fail,
  hoursSchema,
  includeArchivedSchema,
  includeSystemSchema,
  json,
  limitSchema,
  pageSchema,
  searchCountSchema,
  sinceSchema,
  sortSchema,
  timeoutSchema,
  tsSchema,
  untilSchema,
} from './slack-schema';

export const tools = {
  slackListChannelsTool: toolDef({
    name: 'slack_list_channels',
    description:
      '토큰이 볼 수 있는 대화 목록을 id, 이름, 공개 여부, 참여 여부, 인원수, 주제와 함께 JSON으로 반환합니다',
    inputSchema: {
      types: channelTypesSchema,
      limit: channelLimitSchema,
      includeArchived: includeArchivedSchema,
      timeoutMs: timeoutSchema,
    },
    handler: async ({ types, limit, includeArchived, timeoutMs }) => {
      try {
        const channels = await fetchChannels({
          types: types ?? undefined,
          limit: limit ?? undefined,
          includeArchived: includeArchived ?? undefined,
          timeoutMs: timeoutMs ?? undefined,
        });
        const summaries = channels.map(toChannelSummary);
        return json({ channelCount: summaries.length, channels: summaries });
      } catch (err) {
        return fail(err);
      }
    },
  }),

  slackGetChannelHistoryTool: toolDef({
    name: 'slack_get_channel_history',
    description:
      '지정한 채널의 기간 내 대화를 오래된 순으로 정리해 보낸 사람, 시각, 본문, 스레드 답글 수와 함께 JSON으로 반환합니다',
    inputSchema: {
      channel: channelSchema,
      limit: limitSchema,
      since: sinceSchema,
      until: untilSchema,
      hours: hoursSchema,
      includeSystem: includeSystemSchema,
      timeoutMs: timeoutSchema,
    },
    handler: async ({ channel, limit, since, until, hours, includeSystem, timeoutMs }) => {
      try {
        const history = await fetchHistory({
          channel,
          limit: limit ?? undefined,
          since: since ?? undefined,
          until: until ?? undefined,
          hours: hours ?? undefined,
          includeSystem: includeSystem ?? undefined,
          timeoutMs: timeoutMs ?? undefined,
        });

        return json({
          channel,
          channelId: history.channelId,
          window: history.window,
          messageCount: history.messageCount,
          hasMore: history.hasMore,
          messages: history.messages.map(toDigestEntry),
        });
      } catch (err) {
        return fail(err);
      }
    },
  }),

  slackGetThreadTool: toolDef({
    name: 'slack_get_thread',
    description:
      '지정한 스레드의 부모 메시지와 모든 답글을 오래된 순으로 참여자 목록과 함께 JSON으로 반환합니다',
    inputSchema: {
      channel: channelSchema,
      ts: tsSchema,
      limit: limitSchema,
      timeoutMs: timeoutSchema,
    },
    handler: async ({ channel, ts, limit, timeoutMs }) => {
      try {
        const thread = await fetchThread({
          channel,
          ts,
          limit: limit ?? undefined,
          timeoutMs: timeoutMs ?? undefined,
        });

        return json({
          channel,
          channelId: thread.channelId,
          parentTs: thread.parentTs,
          messageCount: thread.messageCount,
          participants: thread.participants,
          parent: thread.parent ? toDigestEntry(thread.parent) : null,
          replies: thread.replies.map(toDigestEntry),
        });
      } catch (err) {
        return fail(err);
      }
    },
  }),

  slackSearchMessagesTool: toolDef({
    name: 'slack_search_messages',
    description:
      '워크스페이스 메시지를 검색해 채널, 보낸 사람, 시각, 본문, 고유 주소를 JSON으로 반환하며 사용자 토큰이 필요합니다',
    inputSchema: {
      query: z
        .string()
        .describe(
          '검색어. in:#dev, from:@jane, after:2026-12-01, "따옴표 구문" 같은 Slack 검색 연산자를 그대로 받습니다',
        ),
      count: searchCountSchema,
      page: pageSchema,
      sort: sortSchema,
      timeoutMs: timeoutSchema,
    },
    handler: async ({ query, count, page, sort, timeoutMs }) => {
      try {
        const result = await searchMessages({
          query,
          count: count ?? undefined,
          page: page ?? undefined,
          sort: sort ?? undefined,
          timeoutMs: timeoutMs ?? undefined,
        });

        return json({
          query: result.query,
          total: result.total,
          page: result.page,
          pageCount: result.pageCount,
          matches: result.matches.map((match) => ({
            ...toDigestEntry(match),
            channelId: match.channelId,
            channelName: match.channelName,
          })),
        });
      } catch (err) {
        return fail(err);
      }
    },
  }),

  slackGetUserInfoTool: toolDef({
    name: 'slack_get_user_info',
    description:
      '지정한 사용자의 id, 표시 이름, 실명, 직함, 상태 문구, 봇 여부, 시간대를 JSON으로 반환합니다',
    inputSchema: {
      user: z
        .string()
        .describe(
          '조회할 사용자. id(U0123ABCD)면 바로 읽고, 이름(@jane, jane)이면 구성원 목록에서 찾습니다',
        ),
      timeoutMs: timeoutSchema,
    },
    handler: async ({ user, timeoutMs }) => {
      try {
        return json(await fetchUserSummary(user, timeoutMs ?? undefined));
      } catch (err) {
        return fail(err);
      }
    },
  }),
};

export const slackListChannelsTool = defineTool(tools.slackListChannelsTool);
export const slackGetChannelHistoryTool = defineTool(tools.slackGetChannelHistoryTool);
export const slackGetThreadTool = defineTool(tools.slackGetThreadTool);
export const slackSearchMessagesTool = defineTool(tools.slackSearchMessagesTool);
export const slackGetUserInfoTool = defineTool(tools.slackGetUserInfoTool);
