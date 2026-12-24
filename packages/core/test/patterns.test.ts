import { describe, expect, it } from 'vitest';
import {
  normalizeFormUrl,
  detectPlatform,
  includesAny,
  LOGIN_PROMPTS,
  LOCKED_PROMPTS,
} from '../src/patterns.js';

describe('normalizeFormUrl', () => {
  it('normalizes Tencent Docs with query, hash route and trailing slash', () => {
    expect(normalizeFormUrl('https://docs.qq.com/form/page/DemoCollection123?t=1&nlc=1#/fill')).toEqual({
      platform: 'tencent_docs', formId: 'DemoCollection123', url: 'https://docs.qq.com/form/page/DemoCollection123',
    });
  });
  it('normalizes Tencent Survey', () => {
    expect(detectPlatform('https://wj.qq.com/s2/123456/abcd/')).toBe('tencent_survey');
    expect(normalizeFormUrl('https://wj.qq.com/s2/123456/abcd?from=wx#/').formId).toBe('123456/abcd');
  });
  it('normalizes Jinshuju variants', () => {
    expect(detectPlatform('https://jsj.top/f/AbCdEf')).toBe('jinshuju');
    expect(detectPlatform('https://jinshuju.net/f/AbCdEf?x=1')).toBe('jinshuju');
    expect(detectPlatform('https://example.jinshuju.net/f/AbCdEf')).toBe('jinshuju');
  });
  it('normalizes WPS/Kdocs forms', () => {
    expect(detectPlatform('https://f.wps.cn/ksform/w/write/AbC123')).toBe('wps_forms');
    expect(detectPlatform('https://f.kdocs.cn/ksform/w/write/AbC123/')).toBe('wps_forms');
    expect(normalizeFormUrl('https://f.wps.cn/ksform/w/write/AbC123?x=1').formId).toBe('AbC123');
  });
  it('keeps the WPS share path without constructing a fill URL', () => {
    expect(detectPlatform('https://f.wps.cn/g/DemoWps1')).toBe('wps_forms');
    expect(normalizeFormUrl('https://f.wps.cn/g/DemoWps1')).toEqual({
      platform: 'wps_forms', formId: 'DemoWps1', url: 'https://f.wps.cn/g/DemoWps1',
    });
  });
  it('does not misclassify other hosts or non-http URLs', () => {
    expect(detectPlatform('https://example.com/form/abc')).toBe('unknown');
    expect(detectPlatform('file:///tmp/x.html')).toBe('unknown');
    expect(detectPlatform('not a url')).toBe('unknown');
  });
});

describe('pattern helpers', () => {
  it('recognizes login and locked prompts without confusing them', () => {
    expect(includesAny('收集表登录后才能填写', LOGIN_PROMPTS)).toBe(true);
    expect(includesAny('收集表登录后才能填写', LOCKED_PROMPTS)).toBe(false);
    expect(includesAny('收集暂未开始', LOCKED_PROMPTS)).toBe(true);
  });
});

it('accepts Jinshuju tenant fill links and rejects unrelated hosts and routes', () => {
  expect(normalizeFormUrl('https://tenant.jsjform.com/f/DemoId?src=test')).toMatchObject({platform:'jinshuju', formId:'DemoId'});
  for (const url of ['https://notjsjform.com/f/id','https://tenant.jsjform.com.example/f/id',
    'https://tenant.jsjform.com/admin/f/id','https://example.com/ksform/w/write/id']) {
    expect(detectPlatform(url)).toBe('unknown');
  }
});
