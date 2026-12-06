import { dateToTs } from './normalize';
import { DEFAULT_WINDOW_HOURS, type TimeWindow } from './types';

/** 조회 기간을 정하는 입력. 모두 선택이고, 아무것도 주지 않으면 최근 24시간입니다. */
export interface WindowOptions {
  /** 시작 시각. ISO 8601 날짜(`2026-12-06`) 또는 일시를 받습니다. */
  since?: string;
  /** 끝 시각. 주지 않으면 지금까지입니다. */
  until?: string;
  /** `since` 대신 쓸 되돌아볼 시간. 0 이하면 기본값으로 올립니다. */
  hours?: number;
  /** 기준 시각. 테스트에서 고정하기 위한 것이고, 실제로는 지금입니다. */
  now?: Date;
}

/**
 * 문자열을 시각으로 바꿉니다.
 *
 * `2026-12-06`처럼 날짜만 준 값은 `Date`가 UTC 자정으로 읽습니다. 그대로 두면
 * 한국에서 "오늘"을 물었을 때 아홉 시간이 밀리므로, 날짜만 온 경우는 실행 환경의
 * 지역 시간대 자정으로 맞춥니다.
 *
 * @throws 읽을 수 없는 값인 경우
 */
export function parseMoment(value: string, label: string): Date {
  const trimmed = value.trim();
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
  const parsed = dateOnly ? new Date(`${trimmed}T00:00:00`) : new Date(trimmed);

  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`${label} is not a readable date: ${value}`);
  }

  return parsed;
}

/**
 * 조회 기간을 Slack에 보낼 형태로 정합니다.
 *
 * `since`가 있으면 그것을 쓰고, 없으면 `hours`만큼 되돌아갑니다. Slack의
 * `oldest`·`latest`는 epoch 초이므로 함께 사람이 읽는 ISO 값도 담아, 도구가 어떤
 * 기간을 봤는지 응답에 적을 수 있게 합니다.
 *
 * @throws `since`·`until`을 읽을 수 없거나 시작이 끝보다 늦은 경우
 */
export function resolveWindow(options: WindowOptions = {}): TimeWindow {
  const now = options.now ?? new Date();
  const until = options.until ? parseMoment(options.until, 'until') : null;

  const hours =
    options.hours !== undefined && options.hours > 0 ? options.hours : DEFAULT_WINDOW_HOURS;
  const since = options.since
    ? parseMoment(options.since, 'since')
    : new Date((until ?? now).getTime() - hours * 3600 * 1000);

  if (until && since.getTime() > until.getTime()) {
    throw new Error(`since (${since.toISOString()}) is later than until (${until.toISOString()})`);
  }

  return {
    oldest: dateToTs(since),
    latest: until ? dateToTs(until) : undefined,
    since: since.toISOString(),
    until: until ? until.toISOString() : null,
  };
}

/**
 * 개수를 Slack이 받는 범위로 자릅니다.
 *
 * 스키마에 `minimum`·`maximum`을 쓸 수 없으므로(04-coding-rules) 범위는 여기서
 * 지킵니다. `null`과 0 이하는 기본값으로 봅니다.
 */
export function clampLimit(value: number | undefined, fallback: number, max: number): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(Math.floor(value), max);
}
