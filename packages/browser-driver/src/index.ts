import { isWpsMissingPage } from './navigate.js';
import { chromium, type BrowserContext, type Page } from 'playwright-core';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { runInPage, type EngineArg } from '@gah/adapters';
import { detectOpenTimes } from '@gah/core';
import type { FieldBinding, FormPlan, FormSnapshot, RunnerBrowser } from '@gah/core';

const MAC_BROWSERS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
];

export function installedBrowsers(): string[] {
  const candidates: string[] = [];
  if (process.platform === 'darwin') candidates.push(...MAC_BROWSERS, ...MAC_BROWSERS.map(path => join(homedir(), path)));
  if (process.platform === 'win32') {
    for (const base of [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]) {
      if (!base) continue;
      candidates.push(
        join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        join(base, 'Chromium', 'Application', 'chrome.exe'),
        join(base, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
        join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      );
    }
  }
  if (process.platform === 'linux') candidates.push('/usr/bin/brave-browser', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable');
  return [...new Set(candidates)].filter(path => existsSync(path));
}

export function findDedicatedBrowser(): string {
  return installedBrowsers()[0] ?? '';
}

export interface DedicatedBrowserOptions {
  profileDir: string;
  executablePath?: string;
  headless?: boolean;
  timeoutMs?: number;
}

/**
 * A browser window managed by the app in its own persistent profile.
 * The normal flow asks for no remote-debugging permission or port file: the
 * user logs in inside this window and may reuse that login until the app closes
 * it or the profile is cleared. The profile is separate from everyday Chrome,
 * Edge or Chromium, so other browser windows are never touched. The renderer
 * receives snapshots/actions over IPC, never CDP.
 */
export class DedicatedBrowser {
  readonly context: BrowserContext;
  page?: Page;
  readonly executablePath: string;
  private opening?: Promise<Page>;
  private constructor(context: BrowserContext, executable: string) {
    this.context = context;
    this.executablePath = executable;
  }

  static async launch(opts: DedicatedBrowserOptions): Promise<DedicatedBrowser> {
    if (opts.executablePath) return this.launchOne(opts, opts.executablePath);
    const paths = installedBrowsers();
    if (!paths.length) throw new Error('没找到支持的浏览器。请安装 Edge、Chrome、Chromium 或 Brave 后重试。');
    for (const [index, path] of paths.entries()) {
      // Keep the original profile for the preferred browser. Never share it
      // with a fallback browser if startup fails (including a profile lock).
      const profileDir = index ? opts.profileDir + '-' + path.split(/[\\/]/).pop() : opts.profileDir;
      try { return await this.launchOne({ ...opts, profileDir }, path); }
      catch { /* try the next installed browser before asking the user */ }
    }
    throw new Error('浏览器没能启动。请关闭助手打开的窗口，再试一次。');
  }

  private static async launchOne(opts: DedicatedBrowserOptions, executablePath: string): Promise<DedicatedBrowser> {
    const context = await chromium.launchPersistentContext(opts.profileDir, {
      executablePath,
      headless: opts.headless ?? false,
      viewport: { width: 1200, height: 850 },
      locale: 'zh-CN',
      args: ['--no-first-run', '--no-default-browser-check', '--disable-sync'],
      timeout: opts.timeoutMs ?? 30000,
    });
    const browser = new DedicatedBrowser(context, executablePath);
    context.on('page', p => { browser.page = p; });
    return browser;
  }

  async open(url: string): Promise<Page> {
    if (this.opening) return this.opening;
    this.opening = (async () => {
      const page = (!this.page?.isClosed() && this.page) || this.context.pages()[0] || await this.context.newPage();
      this.page = page;
      await page.bringToFront();
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 });
      if (isWpsMissingPage(page.url())) throw new Error('链接打开失败，WPS 返回了 404。请从表单的「分享」中重新复制填写链接。');
      return page;
    })();
    try { return await this.opening; } finally { this.opening = undefined; }
  }

  async current(): Promise<Page> {
    if (!this.page || this.page.isClosed()) this.page = this.context.pages().find(p => !p.isClosed());
    if (!this.page) throw new Error('问卷窗口已关闭，请重新打开问卷。');
    return this.page;
  }

  async close(): Promise<void> { await this.context.close(); }
}

/** RunnerBrowser bound to the dedicated browser's current page. */
export class DedicatedFormPage implements RunnerBrowser {
  private browser: Pick<DedicatedBrowser, 'current'>;
  constructor(browser: Pick<DedicatedBrowser, 'current'>) { this.browser = browser; }

  private async evaluate(action: Parameters<typeof runInPage>[0], arg: EngineArg = {}): Promise<unknown> {
    const page = await this.browser.current();
    const source = runInPage.toString();
    return page.evaluate(({ source, action, arg }) => {
      const fn = (0, eval)('(' + source + ')') as (a: string, b: unknown) => unknown;
      return fn(action, arg);
    }, { source, action, arg });
  }

  async snapshot(plan: FormPlan): Promise<FormSnapshot> {
    const raw = await this.evaluate('inspect') as FormSnapshot;
    if (!raw || typeof raw !== 'object') throw new Error('无法读取页面状态');
    if (isWpsMissingPage(raw.url)) throw new Error('链接打开失败，WPS 返回了 404。请从表单的「分享」中重新复制填写链接。');
    // Validate platform/form identity is left to the runner; here enrich the
    // snapshot with open-time hints parsed from visible page text.
    const body = String(await this.evaluate('getBodyText').catch(() => '') ?? '');
    if (raw.platform === 'wps_forms' && !raw.fields.length && /数据不存在|表单不存在/.test(body)) {
      throw new Error(`页面提示「${body.includes('数据不存在') ? '数据不存在' : '表单不存在'}」。请检查 WPS 表单是否仍可访问。`);
    }
    raw.openTimeHints = detectOpenTimes(body, Date.now());
    return raw;
  }

  async reload(): Promise<void> {
    const page = await this.browser.current();
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 35000 });
  }

  async settle(): Promise<void> {
    const page = await this.browser.current();
    await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => undefined);
    // SPAs such as WPS Forms render questions several seconds after
    // domcontentloaded. Wait until a visible question or a terminal page
    // state appears, with a bounded budget: never poll forever and never
    // submit or click anything while waiting.
    const deadline = Date.now() + 12_000;
    let delay = 250;
    while (Date.now() < deadline) {
      await page.waitForTimeout(delay);
      delay = Math.min(delay + 250, 1500);
      const ready = await page.evaluate(() => {
        if (/^#\/(?:submit-result|result)(?:[/?]|$)/.test(location.hash)) return true;
        const text = document.body?.innerText || '';
        if (['f.wps.cn', 'f.kdocs.cn'].includes(location.hostname) && /数据不存在|表单不存在/.test(text)
          && !document.querySelector('.ksapc-questions-write-container, .question')) return true;
        if (/收集表登录后才能填写|登录后才能填写|登录后再填写|请先登录/.test(text)) return true;
        if (/收集已结束|收集已截止|已暂停收集|暂停收集|停止回收|已达收集上限|已达上限/.test(text)) return true;
        if (/收集暂未开始|收集尚未开始|收集未开始|未到开放时间/.test(text)) return true;
        const seen = new Set<Element>();
        const sel = '.question, .field, .ant-form-item, .form-item, .question-item, .form-question, .ksapc-questions-write-container, .j-form-item, [class*="j-field-field_"]';
        for (const el of Array.from(document.querySelectorAll(sel))) {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          if (r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none') {
            seen.add(el);
            return true;
          }
        }
        return false;
      }).catch(() => false);
      if (ready) break;
    }
  }

  async fill(bindings: FieldBinding[]): Promise<void> {
    await this.evaluate('fill', { bindings: JSON.parse(JSON.stringify(bindings)) });
  }

  async setOption(questionKey: string, optionId: string): Promise<void> {
    await this.evaluate('setOption', { questionKey, optionId });
  }

  async clickSubmit(): Promise<void> {
    await this.evaluate('clickSubmit');
  }

  async clickDialogButton(label: string, expectedText?: string, expectedUrl?: string): Promise<void> {
    await this.evaluate('clickDialogButton', { label, expectedText, expectedUrl });
  }

}

export * from './navigate.js';
