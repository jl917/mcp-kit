import { z } from 'zod';
import { text } from '@/common';
import {
  CONVERSATION_TYPES,
  DEFAULT_CHANNEL_TYPES,
  DEFAULT_MESSAGE_LIMIT,
  DEFAULT_SEARCH_COUNT,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_WINDOW_HOURS,
  MAX_CHANNEL_LIMIT,
  MAX_MESSAGE_LIMIT,
  MAX_SEARCH_COUNT,
  SEARCH_SORTS,
} from '@/slack/index';

/**
 * Slack 도구가 공유하는 입력 스키마.
 *
 * OpenAI 도구 스키마는 `default`와 범위 키워드를 받지 않고 모든 필드가 `required`
 * 여야 하므로, 값을 비우는 뜻은 `null`로만 나타냅니다. 기본값과 범위는
 * `describe()`로 모델에 알리고 적용은 `@/slack`이 맡습니다 (04-coding-rules).
 */
export const channelSchema = z
  .string()
  .describe('대상 채널. 이름(dev, #dev) 또는 id(C0123ABCD)를 받고, 토큰이 그 채널에 있어야 합니다');

export const targetSchema = z
  .string()
  .describe(
    '보낼 대상. 채널은 이름이나 id(dev, #dev, C0123ABCD), 사람은 표시 이름이나 id(@jane, U0123ABCD)로 지정합니다',
  );

export const tsSchema = z
  .string()
  .describe('대상 메시지의 ts (예: 1733452800.001200). 스레드는 부모 메시지의 ts를 씁니다');

export const threadTsSchema = z
  .string()
  .nullable()
  .describe('스레드 부모 메시지의 ts. 주면 그 스레드만 보고, null이면 채널 전체를 봅니다');

export const limitSchema = z
  .number()
  .nullable()
  .describe(
    `가져올 메시지 수. null이면 ${DEFAULT_MESSAGE_LIMIT}이고 ${MAX_MESSAGE_LIMIT}을 넘으면 ${MAX_MESSAGE_LIMIT}으로 자릅니다`,
  );

export const sinceSchema = z
  .string()
  .nullable()
  .describe(
    '조회 시작 시각. ISO 8601 날짜(2026-12-06) 또는 일시를 받고, null이면 hours만큼 되돌아갑니다',
  );

export const untilSchema = z
  .string()
  .nullable()
  .describe('조회 끝 시각. ISO 8601로 적고, null이면 현재까지 봅니다');

export const hoursSchema = z
  .number()
  .nullable()
  .describe(
    `since 없이 되돌아볼 시간. null이거나 0 이하면 ${DEFAULT_WINDOW_HOURS}이고, 오늘 하루는 24를 씁니다`,
  );

export const timeoutSchema = z
  .number()
  .nullable()
  .describe(`요청 하나에 허용할 시간(ms). null이거나 0 이하면 ${DEFAULT_TIMEOUT_MS}`);

export const includeSystemSchema = z
  .boolean()
  .nullable()
  .describe('참여·퇴장 같은 시스템 메시지를 포함할지. null이면 제외합니다');

export const channelTypesSchema = z
  .string()
  .nullable()
  .describe(
    `조회할 대화 종류를 쉼표로 이은 값 (${CONVERSATION_TYPES.join(', ')}). null이면 ${DEFAULT_CHANNEL_TYPES}`,
  );

export const channelLimitSchema = z
  .number()
  .nullable()
  .describe(`가져올 채널 수. null이면 ${MAX_CHANNEL_LIMIT}이고 상한도 ${MAX_CHANNEL_LIMIT}입니다`);

export const includeArchivedSchema = z
  .boolean()
  .nullable()
  .describe('보관된 채널도 포함할지. null이면 제외합니다');

export const searchCountSchema = z
  .number()
  .nullable()
  .describe(
    `가져올 검색 결과 수. null이면 ${DEFAULT_SEARCH_COUNT}이고 ${MAX_SEARCH_COUNT}을 넘으면 ${MAX_SEARCH_COUNT}으로 자릅니다`,
  );

export const pageSchema = z
  .number()
  .nullable()
  .describe('1부터 세는 검색 결과 쪽 번호. null이면 1');

export const sortSchema = z
  .enum(SEARCH_SORTS)
  .nullable()
  .describe('검색 결과 정렬 기준. null이면 score(관련도)이고 timestamp는 최신순');

/** 기간으로 채널을 훑는 도구가 공유하는 입력. */
export const windowSchema = {
  channel: channelSchema,
  limit: limitSchema,
  since: sinceSchema,
  until: untilSchema,
  hours: hoursSchema,
  timeoutMs: timeoutSchema,
};

/**
 * 핸들러가 던진 오류를 호출한 모델이 읽을 문장으로 바꿉니다.
 *
 * Slack의 오류 코드(`channel_not_found`, `not_in_channel`, `missing_scope`)를 그대로
 * 실어 보내므로, 모델이 권한 문제와 잘못된 채널 이름을 구분할 수 있습니다.
 */
export function fail(err: unknown) {
  return text(`Error: ${(err as Error).message}`);
}

/** 결과를 사람이 읽을 수 있는 JSON 문자열로 담습니다. */
export function json(value: unknown) {
  return text(JSON.stringify(value, null, 2));
}

/** 핸들러가 받는 기간 관련 입력을 도메인 계층의 옵션으로 바꿉니다. */
export function toWindowOptions(input: {
  limit: number | null;
  since: string | null;
  until: string | null;
  hours: number | null;
  timeoutMs: number | null;
}) {
  return {
    limit: input.limit ?? undefined,
    since: input.since ?? undefined,
    until: input.until ?? undefined,
    hours: input.hours ?? undefined,
    timeoutMs: input.timeoutMs ?? undefined,
  };
}
