import { describe, expect, it } from 'vitest';
import { detectOpenTimes } from '../src/index.js';

const local = (y: number, m: number, d: number, h: number, mi: number) => new Date(y, m - 1, d, h, mi).getTime();
const NOW = local(2026, 12, 16, 18, 0);

describe('detectOpenTimes', () => {
  it('finds Tencent Docs collection start and ignores work-time description', () => {
    const body = '工作时间 12月18日上午9点开始\n工作内容 粘贴背签、摆水等\n12-16 18:00开始';
    const got = detectOpenTimes(body, NOW);
    expect(got.map(x => new Date(x.at).getFullYear() + '-' + (new Date(x.at).getMonth() + 1) + '-' + new Date(x.at).getDate() + ' ' + new Date(x.at).getHours() + ':' + String(new Date(x.at).getMinutes()).padStart(2, '0'))).toEqual(['2026-12-16 18:00']);
    expect(got[0]?.raw).toBe('12-16 18:00开始');
  });

  it('finds explicit year / Chinese date / AM-PM times', () => {
    const a = detectOpenTimes('2027-01-02 09:30开放', NOW);
    expect(a).toHaveLength(1);
    expect(new Date(a[0]!.at).getFullYear()).toBe(2027);
    const b = detectOpenTimes('12月16日下午6:05开始', NOW);
    expect(b).toHaveLength(1);
    expect(new Date(b[0]!.at).getHours()).toBe(18);
    expect(new Date(b[0]!.at).getMinutes()).toBe(5);
  });

  it('uses the nearest valid future date when the page omits a year', () => {
    // Past date this year -> next year, not a year in the past.
    expect(detectOpenTimes('12-20 09:30开始', NOW)[0]!.at).toBe(local(2026, 12, 20, 9, 30));
    // Past clock time today -> next year's occurrence.
    expect(detectOpenTimes('12-16 18:00开始', NOW)[0]!.at).toBe(local(2026, 12, 16, 18, 0));
    expect(detectOpenTimes('12-16 17:59开始', NOW)[0]!.at).toBe(local(2027, 12, 16, 17, 59));
    // Explicitly named year is never rolled forward.
    expect(detectOpenTimes('2025-01-02 09:30开放', NOW)[0]!.at).toBe(local(2025, 1, 2, 9, 30));
  });

  it('advances to the next valid leap-year date and handles year rollover in December', () => {
    const beforeLeap = local(2025, 1, 1, 7, 0);
    expect(detectOpenTimes('02-29 09:00开始', beforeLeap)[0]!.at).toBe(local(2028, 2, 29, 9, 0));
    const nearNewYear = local(2026, 12, 31, 23, 0);
    expect(detectOpenTimes('01-01 08:00开始', nearNewYear)[0]!.at).toBe(local(2027, 1, 1, 8, 0));
    // One month ahead remains this year's occurrence, not next month's skip.
    const lateDec = local(2026, 12, 31, 23, 0);
    expect(detectOpenTimes('01-02 08:00开始', lateDec)[0]!.at).toBe(local(2027, 1, 2, 8, 0));
    expect(detectOpenTimes('01-01 23:00开始', lateDec)[0]!.at).toBe(local(2027, 1, 1, 23, 0));
  });

  it('ignores deadlines, missing start words and approximate times', () => {
    expect(detectOpenTimes('截止时间 12-16 18:00 开始前请注意', NOW)).toEqual([]);
    expect(detectOpenTimes('12-16 18:00', NOW)).toEqual([]);
    expect(detectOpenTimes('12月18日上午9点开始', NOW)).toEqual([]);
    expect(detectOpenTimes('活动 12-16 18:00结束', NOW)).toEqual([]);
  });
});
