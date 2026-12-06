import { z } from 'zod';
import { defineTool, toolDef } from '@/common';
import { addReaction, postMessage } from '@/slack/index';
import { channelSchema, fail, json, targetSchema, timeoutSchema, tsSchema } from './slack-schema';

export const tools = {
  slackSendMessageTool: toolDef({
    name: 'slack_send_message',
    description:
      '지정한 채널이나 사람에게 메시지를 보내고 전송된 채널 id, ts, 고유 주소를 JSON으로 반환합니다',
    inputSchema: {
      target: targetSchema,
      text: z.string().describe('보낼 본문. Slack 마크업(*굵게*, `코드`, <@U123>)을 그대로 씁니다'),
      threadTs: z
        .string()
        .nullable()
        .describe(
          '스레드 부모의 ts. 주면 그 스레드의 답글로 달리고, null이면 새 메시지로 보냅니다',
        ),
      replyBroadcast: z
        .boolean()
        .nullable()
        .describe(
          '스레드 답글을 채널에도 함께 보일지. threadTs가 있을 때만 적용되고 null이면 false',
        ),
      timeoutMs: timeoutSchema,
    },
    handler: async ({ target, text: body, threadTs, replyBroadcast, timeoutMs }) => {
      try {
        return json(
          await postMessage({
            target,
            text: body,
            threadTs: threadTs ?? undefined,
            replyBroadcast: replyBroadcast ?? undefined,
            timeoutMs: timeoutMs ?? undefined,
          }),
        );
      } catch (err) {
        return fail(err);
      }
    },
  }),

  slackReplyThreadTool: toolDef({
    name: 'slack_reply_thread',
    description: '지정한 스레드에 답글을 달고 전송된 채널 id, ts, 고유 주소를 JSON으로 반환합니다',
    inputSchema: {
      channel: channelSchema,
      threadTs: z.string().describe('답글을 달 스레드 부모 메시지의 ts (예: 1733452800.001200)'),
      text: z.string().describe('보낼 본문. Slack 마크업을 그대로 씁니다'),
      replyBroadcast: z
        .boolean()
        .nullable()
        .describe('답글을 채널에도 함께 보일지. null이면 false로 스레드 안에만 남깁니다'),
      timeoutMs: timeoutSchema,
    },
    handler: async ({ channel, threadTs, text: body, replyBroadcast, timeoutMs }) => {
      try {
        return json(
          await postMessage({
            target: channel,
            text: body,
            threadTs,
            replyBroadcast: replyBroadcast ?? undefined,
            timeoutMs: timeoutMs ?? undefined,
          }),
        );
      } catch (err) {
        return fail(err);
      }
    },
  }),

  slackAddReactionTool: toolDef({
    name: 'slack_add_reaction',
    description:
      '지정한 메시지에 이모지 리액션을 추가하고 적용된 채널 id, ts, 이름을 JSON으로 반환합니다',
    inputSchema: {
      channel: channelSchema,
      ts: tsSchema,
      name: z
        .string()
        .describe(
          '이모지 이름. 콜론 없이 적고(thumbsup, white_check_mark) 콜론이 붙어 오면 떼어 냅니다',
        ),
      timeoutMs: timeoutSchema,
    },
    handler: async ({ channel, ts, name, timeoutMs }) => {
      try {
        return json(await addReaction({ channel, ts, name, timeoutMs: timeoutMs ?? undefined }));
      } catch (err) {
        return fail(err);
      }
    },
  }),
};

export const slackSendMessageTool = defineTool(tools.slackSendMessageTool);
export const slackReplyThreadTool = defineTool(tools.slackReplyThreadTool);
export const slackAddReactionTool = defineTool(tools.slackAddReactionTool);
