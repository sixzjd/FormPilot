import { it, expect } from 'vitest';
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import { findDedicatedBrowser } from '../../packages/browser-driver/src';

const executablePath = findDedicatedBrowser();
it.skipIf(!executablePath)('gates submission on agreement and per-plan permission in the renderer', async () => {
  const bundle = await build({
    entryPoints: ['apps/desktop/src/renderer/main.tsx'], bundle: true, write: false,
    jsx: 'automatic', define: {'process.env.NODE_ENV': '"production"'},
  });
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1120, height: 760 } });
    page.setDefaultTimeout(3000);
    await page.setContent('<div id="root"></div>');
    await page.evaluate(() => {
      const snapshot = { title: '活动报名测试', formId: 'test', platform: 'wps_forms', collection: 'open', login: 'logged_in',
        fields: [{key:'q1', label:'昵称', kind:'text', visible:true, required:true, enabled:true}], canSubmit: true };
      Object.defineProperty(navigator, 'clipboard', {value: {
        writeText: async (text: string) => { Object.assign(window, { copied: text }); },
      }});
      Object.assign(window, { gah: {
        browser: { open: async () => ({ snapshot }) },
        plan: { onEvent: () => () => {}, onDone: (cb: unknown) => { Object.assign(window, { done: cb }); return () => {}; },
          start: async (p: unknown) => { Object.assign(window, { started: p }); return { started:true }; } },
      } });
    });
    await page.addScriptTag({content:bundle.outputFiles[0]!.text});
    const copy = page.getByRole('button', { name: '一键复制' });
    expect(await copy.isDisabled()).toBe(true);
    await page.getByLabel('问卷链接').fill('https://example.invalid/test');
    await page.getByText('打开问卷', {exact:true}).click();
    await page.getByLabel('昵称').fill('测试');
    await copy.click();
    await page.getByText('日志已复制').waitFor();
    const copied = await page.evaluate(() => (window as any).copied);
    expect(copied).toBe(await page.getByRole('log').innerText());
    expect(copied).not.toContain('example.invalid');
    expect(copied).not.toContain('仅用于辅助信息确认');
    expect(await page.evaluate(() => document.querySelector('[role=log]')!.getBoundingClientRect().top >
      document.querySelector('#log-title')!.getBoundingClientRect().bottom)).toBe(true);
    const agree = page.locator('#auto-agree'), submit = page.locator('#auto-submit');
    expect(await submit.isDisabled()).toBe(true);
    await agree.check();
    await submit.click();
    await page.keyboard.press('Escape');
    expect(await submit.isChecked()).toBe(false);
    await submit.click();
    await page.getByText('取消', {exact:true}).click();
    expect(await submit.isChecked()).toBe(false);
    await submit.click();
    await page.getByText('确认开启').click();
    expect(await submit.isChecked()).toBe(true);
    await agree.uncheck();
    expect(await submit.isDisabled()).toBe(true);
    expect(await submit.isChecked()).toBe(false);
    await agree.check();
    await submit.click();
    await page.getByText('确认开启').click();
    await page.locator('.risk input').check();
    await page.getByText('启动计划', {exact:true}).click();
    expect(await page.evaluate(() => (window as any).started.submission)).toEqual({enabled:true, autoAgree:true, confirmSubmission:true});
    await page.evaluate(() => (window as any).done({ status:'submit_timeout' }));
    await page.getByText('提交超时', {exact:true}).waitFor();
    expect(await submit.isDisabled()).toBe(true);
    expect(await submit.isChecked()).toBe(false);
    expect(await page.locator('.risk input').isChecked()).toBe(false);
  } finally { await browser.close(); }
});
