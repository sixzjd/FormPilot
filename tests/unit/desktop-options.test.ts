import { expect, it } from 'vitest';
import { agreementId, localDateTime, suggestedTime } from '../../apps/desktop/src/renderer/choices';
import { formEntryUrl, isWpsMissingPage } from '../../packages/browser-driver/src/navigate';
import { detectOpenTimes } from '../../packages/core/src/timeDetection';

it('opens WPS links verbatim and recognizes only the WPS error route', () => {
  const short = 'https://f.wps.cn/g/DemoWps2?from=share&key=a%2Bb#form';
  expect(formEntryUrl(short)).toBe(short);
  expect(isWpsMissingPage('https://f.wps.cn/w/404')).toBe(true);
  expect(isWpsMissingPage('https://example.org/w/404')).toBe(false);
  expect(isWpsMissingPage(short)).toBe(false);
});

it('uses one explicit start time when locked, now when open, never a deadline', () => {
  const now = new Date(2026, 11, 20).getTime();
  const hints = detectOpenTimes('开放时间：12月24日 10:00:35\n截止时间：12月25日 12:00', now);
  expect(localDateTime(suggestedTime('locked', hints)!.at)).toBe('2026-12-24T10:00:35');
  expect(detectOpenTimes('开始时间：2026-12-24 10:00:35', now)[0]?.at).toBe(hints[0]?.at);
  expect(suggestedTime('locked', [...hints, ...hints])).toBeUndefined();
  expect(suggestedTime('locked', [])).toBeUndefined();
  expect(suggestedTime('open', hints, now)?.at).toBe(now);
  expect(suggestedTime('closed', hints)).toBeUndefined();
});

it('limits automatic selection to a single explicit agreement option', () => {
  const question = { visible: true, kind: 'confirm', label: '活动协议', options: [{id:'o0', label:'我已阅读并同意活动协议'}] };
  expect(agreementId(question)).toBe('o0');
  expect(agreementId({...question, visible:false})).toBeUndefined();
  expect(agreementId({...question, options:[...question.options, {id:'o1',label:'不同意'}]})).toBeUndefined();
  for (const label of ['我确认符合条件', '我已阅读但不同意协议', '我同意接收营销邮件', '我已阅读']) {
    expect(agreementId({...question, options:[{id:'o0',label}]})).toBeUndefined();
  }
});
