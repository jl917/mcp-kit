import { z } from 'zod';
import { defineTool, toolDef } from '@/common';
import {
  collectChannelDigest,
  collectMultiChannelDigest,
  fetchThread,
  parseChannelList,
  summarizeByPerson,
  toDigestEntry,
} from '@/slack/index';
import {
  channelSchema,
  fail,
  hoursSchema,
  json,
  limitSchema,
  sinceSchema,
  timeoutSchema,
  tsSchema,
  untilSchema,
  windowSchema,
} from './slack-schema';

export const tools = {
  slackSummarizeChannelTool: toolDef({
    name: 'slack_summarize_channel',
    description:
      '지정한 채널의 기간 내 대화와 참여자별 발언 수, 주제 수를 모아 JSON으로 반환하며 요약문은 호출한 모델이 작성합니다',
    inputSchema: { ...windowSchema },
    handler: async ({ channel, limit, since, until, hours, timeoutMs }) => {
      try {
        const digest = await collectChannelDigest({
          channel,
          limit: limit ?? undefined,
          since: since ?? undefined,
          until: until ?? undefined,
          hours: hours ?? undefined,
          timeoutMs: timeoutMs ?? undefined,
        });

        return json({
          channel: digest.channel,
          channelId: digest.channelId,
          window: digest.window,
          messageCount: digest.messageCount,
          threadCount: digest.threadCount,
          hasMore: digest.hasMore,
          participants: digest.participants,
          messages: digest.messages.map(toDigestEntry),
        });
      } catch (err) {
        return fail(err);
      }
    },
  }),

  slackSummarizeThreadTool: toolDef({
    name: 'slack_summarize_thread',
    description:
      '지정한 스레드의 부모와 답글 전체를 참여자 목록과 함께 모아 JSON으로 반환하며 요약문은 호출한 모델이 작성합니다',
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

  slackDailyReportTool: toolDef({
    name: 'slack_daily_report',
    description:
      '지정한 채널들의 기간 내 대화를 채널별·사람별로 묶어 JSON으로 반환하며 보고서 문장은 호출한 모델이 작성합니다',
    inputSchema: {
      channels: z
        .string()
        .describe(
          '보고서에 넣을 채널을 쉼표로 이은 값 (예: dev,design,C0123ABCD). 읽지 못한 채널은 failures에 담깁니다',
        ),
      limit: limitSchema,
      since: sinceSchema,
      until: untilSchema,
      hours: hoursSchema,
      timeoutMs: timeoutSchema,
    },
    handler: async ({ channels, limit, since, until, hours, timeoutMs }) => {
      try {
        const names = parseChannelList(channels);
        const report = await collectMultiChannelDigest(names, {
          limit: limit ?? undefined,
          since: since ?? undefined,
          until: until ?? undefined,
          hours: hours ?? undefined,
          timeoutMs: timeoutMs ?? undefined,
        });

        return json({
          window: report.window,
          requestedChannels: names,
          messageCount: report.messageCount,
          failures: report.failures,
          byPerson: summarizeByPerson(report.channels),
          channels: report.channels.map((digest) => ({
            channel: digest.channel,
            channelId: digest.channelId,
            messageCount: digest.messageCount,
            threadCount: digest.threadCount,
            hasMore: digest.hasMore,
            participants: digest.participants,
            messages: digest.messages.map(toDigestEntry),
          })),
        });
      } catch (err) {
        return fail(err);
      }
    },
  }),
};

export const slackSummarizeChannelTool = defineTool(tools.slackSummarizeChannelTool);
export const slackSummarizeThreadTool = defineTool(tools.slackSummarizeThreadTool);
export const slackDailyReportTool = defineTool(tools.slackDailyReportTool);
