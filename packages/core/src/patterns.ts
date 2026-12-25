import type { Platform } from './types.js';

/** Canonicalise the URL so session parameters and fill routes do not define form identity. */
export function normalizeFormUrl(input: string): { platform: Platform; url: string; formId: string } {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return { platform: 'unknown', url: input.trim(), formId: '' };
  }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    return { platform: 'unknown', url: u.href, formId: '' };
  }
  let platform: Platform = 'unknown';
  let formId = '';
  if (/^(?:www\.)?wjx\.(?:cn|com|top)$/.test(host) && !u.username && !u.password && !u.port) {
    const id = u.pathname.match(/^\/(?:vm|vj|m|jq|hj|v)\/([a-z0-9_-]+)\.aspx\/?$/i)?.[1];
    if (id) return { platform: 'wjx', formId: id, url: 'https://' + host + u.pathname };
  }
  // Tencent Docs collection form, e.g. https://docs.qq.com/form/page/ID#/fill
  let m = host === 'docs.qq.com' ? u.pathname.match(/^\/form\/page\/([^/]+)\/?$/) : null;
  if (m?.[1]) {
    platform = 'tencent_docs';
    formId = m[1];
    return { platform, formId, url: `https://docs.qq.com/form/page/${formId}` };
  }
  // Tencent Survey, e.g. https://wj.qq.com/s2/123456/abc/ or /survey/... variants
  if (host === 'wj.qq.com') {
    const p = u.pathname.replace(/\/+$/, '');
    if (p && p !== '') {
      platform = 'tencent_survey';
      formId = p.split('/').filter(Boolean).slice(-2).join('/');
      return { platform, formId, url: `https://wj.qq.com${p}` };
    }
  }
  if (host.endsWith('.jsjform.com')) {
    const id = u.pathname.match(/^\/f\/([A-Za-z0-9_-]+)\/?$/)?.[1];
    if (id) return { platform: 'jinshuju', formId: id, url: `https://${host}/f/${id}` };
  }
  // Jinshuju short links and long-form custom domains can both be submitted.
  // Static analysis cannot enumerate customer domains; adapters recognise their pages.
  if (host === 'jinshuju.net' || host === 'jinshuju.com' || host === 'jsj.top' || host.endsWith('.jinshuju.net')) {
    const parts = u.pathname.split('/').filter(Boolean);
    const idx = parts.findIndex(p => p === 'f' || p === 'forms' || p === 'form');
    const fpart = parts[idx + 1];
    if (idx >= 0 && fpart) {
      platform = 'jinshuju';
      formId = fpart;
      return { platform, formId, url: `${u.protocol}//${host}/${parts.slice(0, idx + 2).join('/')}` };
    }
  }
  // WPS Forms / Kingsoft docs form endpoints.
  // Preserve the share path. Only WPS determines its redirect destination.
  const wpsWrite = u.pathname.match(/^\/ksform\/w\/write\/([^/]+)/);
  const wpsShort = (host === 'f.wps.cn' || host === 'f.kdocs.cn')
    ? u.pathname.match(/^\/g\/([A-Za-z0-9_-]+)\/?$/)
    : null;
  if (
    (wpsWrite && (host === 'f.wps.cn' || host === 'f.kdocs.cn')) ||
    wpsShort ||
    (host === 'form.wps.cn' && /^\/form\/[^/]+/.test(u.pathname)) ||
    ((host === 'www.wps.cn' || host === 'www.kdocs.cn') &&
      /\/forms?\/(write|fill|[A-Za-z0-9_-]+)/.test(u.pathname))
  ) {
    platform = 'wps_forms';
    formId = (wpsWrite?.[1] || wpsShort?.[1] || u.pathname.replace(/^\/ksform\/w\/write\//, '').split('/')[0] || u.pathname) as string;
    return { platform, formId, url: `${u.protocol}//${host}${u.pathname.replace(/\/+$/, '')}` };
  }
  return { platform: 'unknown', url: `${u.protocol}//${host}${u.pathname.replace(/\/+$/, '')}`, formId: '' };
}

export function detectPlatform(input: string): Platform {
  return normalizeFormUrl(input).platform;
}

/** Page-level login prompts that mean a form is present but cannot yet be entered. */
export const LOGIN_PROMPTS = [
  '收集表登录后才能填写',
  '请先登录',
  '登录后才能填写',
  '请登录后填写',
  '登录后继续',
  '登录后填写',
  'Login to continue',
  'Sign in to continue',
];

export const LOCKED_PROMPTS = [
  '收集暂未开始',
  '收集尚未开始',
  '收集未开始',
  '尚未开始收集',
  '问卷暂未开始',
  '问卷尚未开始',
  '问卷未开始',
  '填写尚未开始',
  '暂未开始',
  '尚未开放',
  '未到开放时间',
];

export const CLOSED_PROMPTS = [
  '收集已结束',
  '收集已截止',
  '收集结束',
  '已达收集上限',
  '已达填写上限',
  '已达上限',
  '问卷已结束',
  '问卷已暂停',
  '暂停收集',
  '已停止收集',
  '已暂停收集',
  '停止收集',
  '已截止',
  '已关闭',
  '你已提交过',
  '你已提交',
  '已提交过',
];

/** Known second-step dialog labels. These are evidence, not an invitation to click anything. */
export const SUBMIT_CONFIRM_PROMPTS = [
  '确认提交', '确定要提交', '是否提交', '确认要提交', '确认提交你的结果吗',
  '确认提交吗',
  '确定要提交吗',
  '是否确认提交',
  '提交后不可修改',
  '确定提交',
];

export const SUBMITTED_PROMPTS = ['已提交', '提交成功', '提交已完成', '感谢你', '感谢您的'];

export function includesAny(text: string, patterns: string[]): boolean {
  return patterns.some(p => text.includes(p));
}

export const CONFIRM_BUTTON_LABELS = ['确认', '确定', '确认提交', '确定提交'];
export const CANCEL_BUTTON_LABELS = ['取消', '再想想', '暂不提交'];
