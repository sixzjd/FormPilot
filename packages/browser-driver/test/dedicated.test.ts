import { describe, expect, it } from 'vitest';
import http from 'node:http';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { DedicatedBrowser, DedicatedFormPage, findDedicatedBrowser } from '../src/index.js';

const fixtureUrl = pathToFileURL(resolve(process.cwd(), 'tests/fixtures/form.html')).href;
const exe = findDedicatedBrowser();
const run = exe ? describe : describe.skip;

run('dedicated browser against local synthetic form', () => {
  it('stops at WPS errors without guessing a URL and reads valid WPS landing pages', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gah-wps-test-'));
    const browser = await DedicatedBrowser.launch({ profileDir: dir, headless: true, executablePath: exe });
    try {
      const host = 'https://f.wps.cn';
      const visits: string[] = [];
      browser.context.on('request', request => {
        if (request.isNavigationRequest()) visits.push(request.url());
      });
      await browser.context.route('**/*', route => {
        const path = new URL(route.request().url()).pathname;
        // Simulate the final location within the intercepted document.
        // HTTP redirect targets can bypass Playwright routing.
        if (path === '/g/Missing') return route.fulfill({ contentType: 'text/html', body: `<script>history.replaceState(null, '', '/w/404')</script>404` });
        if (path === '/ksform/w/write/Deleted') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<p>数据不存在</p>' });
        if (path !== '/g/TestId') return route.abort();
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
          <script>history.replaceState(null, "", "/ksform/w/write/TestId")</script>
          <div class="question"><div class="question-title">我已阅读并同意活动协议</div>
          <label><input type="checkbox" id="agree">我已阅读并同意活动协议</label></div>
          <label><input type="checkbox" id="other">订阅</label><button>提交</button>` });
      });
      const missing = host + '/g/Missing?source=abc';
      await expect(browser.open(missing)).rejects.toThrow('404');
      expect(visits).toEqual([missing]);
      await browser.open(host + '/ksform/w/write/Deleted');
      await expect(new DedicatedFormPage(browser).snapshot({} as never)).rejects.toThrow('数据不存在');
      const page = await browser.open(host + '/g/TestId');
      expect(page.url()).toBe(host + '/ksform/w/write/TestId');
      const form = new DedicatedFormPage(browser);
      const snap = await form.snapshot({} as never);
      expect(snap.formId).toBe('TestId');
      expect(snap.fields[0]?.options?.[0]?.label).toBe('我已阅读并同意活动协议');
      await form.setOption('q0', 'o0');
      expect(await page.isChecked('#agree')).toBe(true);
      expect(await page.isChecked('#other')).toBe(false);
    } finally {
      await browser.close();
      await rm(dir, { recursive: true, force: true });
    }
  }, 60000);

  it('detects text/phone/confirm questions and fills via real DOM events', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gah-browser-test-'));
    const browser = await DedicatedBrowser.launch({ profileDir: dir, headless: true, executablePath: exe });
    try {
      await browser.open(fixtureUrl);
      const page = new DedicatedFormPage(browser);
      const plan = {
        id: 't', platform: 'unknown' as const, formUrl: fixtureUrl, formId: '', title: '本地模拟表单 · 仅测试',
        fingerprint: [], bindings: [
          { questionKey: 'q0', label: '学号', kind: 'text' as const, value: '001234' },
          { questionKey: 'q1', label: '姓名', kind: 'text' as const, value: '测试姓名' },
          { questionKey: 'q2', label: '请填写手机号', kind: 'phone' as const, value: '13800000000' },
          { questionKey: 'q3', label: '我已确认符合岗位要求', kind: 'confirm' as const, value: 'yes', confirmedOption: '我已确认符合岗位要求（完成问卷后请留意扫码加群）' },
        ],
        openAt: Date.now() - 1000, autoRefreshAtOpen: false, submission: { enabled: false },
      };
      const snap = await page.snapshot(plan as never);
      expect(snap.fields.map(f => f.key)).toEqual(['q0', 'q1', 'q2', 'q3']);
      expect(snap.fields[3]?.options?.[0]?.label).toBe('我已确认符合岗位要求（完成问卷后请留意扫码加群）');
      expect(snap.collection).toBe('open');
      await page.fill(plan.bindings as never);
      await page.setOption!('q3', 'o0');
      const after = await page.snapshot(plan as never);
      expect(after.fields[0]?.value).toBe('001234');
      expect(after.fields[3]?.options?.[0]?.selected).toBe(true);
    } finally {
      await browser.close();
      await rm(dir, { recursive: true, force: true });
    }
  }, 60000);

  it('keeps a browser-written session cookie across app-owned browser restarts without reading its files', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gah-browser-session-'));
    let server: http.Server | undefined;
    let browser: DedicatedBrowser | undefined;
    try {
      server = http.createServer((req, res) => {
        const loggedIn = /(?:^|;\s*)gah_local_session=kept/.test(req.headers.cookie || '');
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><title>local session persistence test</title><p>${loggedIn ? 'local-session-present' : 'local-session-empty'}</p>`);
      });
      await new Promise<void>(r => server!.listen(0, '127.0.0.1', r));
      const url = `http://127.0.0.1:${(server.address() as any).port}/`;
      browser = await DedicatedBrowser.launch({ profileDir: dir, headless: true, executablePath: exe });
      const page = await browser.open(url);
      expect(await page.evaluate(() => document.body.innerText)).toBe('local-session-empty');
      await page.evaluate(() => { document.cookie = 'gah_local_session=kept; max-age=3600; path=/'; });
      await page.reload({ waitUntil: 'domcontentloaded' });
      expect(await page.evaluate(() => document.body.innerText)).toBe('local-session-present');
      // Close as the app does on quit. No port file is read anywhere.
      await browser.close();
      browser = await DedicatedBrowser.launch({ profileDir: dir, headless: true, executablePath: exe });
      const reopened = await browser.open(url);
      expect(await reopened.evaluate(() => document.body.innerText)).toBe('local-session-present');
    } finally {
      if (browser) await browser.close();
      if (server) await new Promise<void>(r => server!.close(() => r()));
      await rm(dir, { recursive: true, force: true });
    }
  }, 60000);

  it('exposes no port-file lookup or existing-browser attach API in normal browser code', async () => {
    const driver = await import('../src/index.js');
    expect('AttachedBrowser' in driver).toBe(false);
    expect('parseDevToolsActivePort' in driver).toBe(false);
    expect('existingEdgeUserDataDir' in driver).toBe(false);
    expect(findDedicatedBrowser()).toBe(exe);
  });
});
