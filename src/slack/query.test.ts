import { describe, expect, it } from '@rstest/core';
import { clampLimit, parseMoment, resolveWindow } from './query';

const NOW = new Date('2026-12-06T12:00:00.000Z');

describe('parseMoment()', () => {
  it('should read a full ISO instant', () => {
    expect(parseMoment('2026-12-06T04:00:00Z', 'since').toISOString()).toBe(
      '2026-12-06T04:00:00.000Z',
    );
  });

  // 날짜만 온 값을 UTC 자정으로 읽으면 한국에서 "오늘"을 물을 때 아홉 시간이 밀린다.
  it('should read a date-only value as local midnight', () => {
    const parsed = parseMoment('2026-12-06', 'since');

    expect(parsed.getFullYear()).toBe(2026);
    expect(parsed.getMonth()).toBe(11);
    expect(parsed.getDate()).toBe(6);
    expect(parsed.getHours()).toBe(0);
    expect(parsed.getMinutes()).toBe(0);
  });

  it('should fail with the field name when the value is unreadable', () => {
    expect(() => parseMoment('어제', 'since')).toThrow(/since is not a readable date: 어제/);
    expect(() => parseMoment('  ', 'until')).toThrow(/until is not a readable date/);
  });
});

describe('resolveWindow()', () => {
  it('should look back 24 hours when nothing is given', () => {
    const window = resolveWindow({ now: NOW });

    expect(window.since).toBe('2026-12-05T12:00:00.000Z');
    expect(window.until).toBeNull();
    expect(window.oldest).toBe('1796472000.000000');
    expect(window.latest).toBeUndefined();
  });

  it('should look back the requested number of hours', () => {
    expect(resolveWindow({ hours: 3, now: NOW }).since).toBe('2026-12-06T09:00:00.000Z');
  });

  it('should fall back to 24 hours for a non-positive value', () => {
    expect(resolveWindow({ hours: 0, now: NOW }).since).toBe('2026-12-05T12:00:00.000Z');
    expect(resolveWindow({ hours: -5, now: NOW }).since).toBe('2026-12-05T12:00:00.000Z');
  });

  it('should prefer an explicit start over the hour count', () => {
    const window = resolveWindow({ since: '2026-12-01T00:00:00Z', hours: 3, now: NOW });
    expect(window.since).toBe('2026-12-01T00:00:00.000Z');
  });

  it('should carry an explicit end into both forms', () => {
    const window = resolveWindow({
      since: '2026-12-06T00:00:00Z',
      until: '2026-12-06T06:00:00Z',
      now: NOW,
    });

    expect(window.until).toBe('2026-12-06T06:00:00.000Z');
    expect(window.latest).toBe('1796536800.000000');
  });

  // 끝이 주어졌으면 되돌아보는 기준은 지금이 아니라 그 끝이어야 한다.
  it('should count the hours back from the end when one is given', () => {
    const window = resolveWindow({ hours: 2, until: '2026-12-06T06:00:00Z', now: NOW });
    expect(window.since).toBe('2026-12-06T04:00:00.000Z');
  });

  it('should reject a start that is later than the end', () => {
    expect(() =>
      resolveWindow({ since: '2026-12-06T10:00:00Z', until: '2026-12-06T06:00:00Z' }),
    ).toThrow(/is later than until/);
  });
});

describe('clampLimit()', () => {
  it('should keep a value inside the range', () => {
    expect(clampLimit(50, 100, 1000)).toBe(50);
  });

  it('should use the fallback for null, zero, and negative values', () => {
    expect(clampLimit(undefined, 100, 1000)).toBe(100);
    expect(clampLimit(0, 100, 1000)).toBe(100);
    expect(clampLimit(-3, 100, 1000)).toBe(100);
    expect(clampLimit(Number.NaN, 100, 1000)).toBe(100);
  });

  it('should cut a value above the maximum', () => {
    expect(clampLimit(5000, 100, 1000)).toBe(1000);
  });

  it('should drop a fractional part', () => {
    expect(clampLimit(12.7, 100, 1000)).toBe(12);
  });
});
