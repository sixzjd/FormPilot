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
        readText: async () => '请填写：https://www.wjx.cn/vm/Test.aspx?track=1。',
        writeText: async (text: string) => { Object.assign(window, { copied: text }); },
      }});
      Object.assign(window, { gah: {
        settings: {
          onOpen: (cb: unknown) => { Object.assign(window, {openSettings:cb}); return () => {}; },
          get: async () => ({version:'0.1.1', choices:['Microsoft Edge'],selected:'auto'}),
          choose: async (v: string) => v,
          clear: async (scope:string) => document.body.dataset.cleared = scope,
        },
        browser: { open: async () => ({ snapshot }) },
        plan: { onEvent: () => () => {}, onDone: (cb: unknown) => { Object.assign(window, { done: cb }); return () => {}; },
          start: async (p: unknown) => { Object.assign(window, { started: p }); return { started:true }; } },
      } });
    });
    await page.addScriptTag({content:bundle.outputFiles[0]!.text});
    const gear = page.getByRole('button', {name:'设置',exact:true});
    await gear.click();
    expect((await gear.boundingBox())!.x).toBeGreaterThan(900);
    const picker = page.getByRole('combobox',{name:'独立浏览器'});
    await page.getByText('版本 0.1.1').waitFor();
    await page.getByRole('button',{name:'Github'}).waitFor();
    await picker.click();
    await page.keyboard.press('Escape');
    expect(await picker.getAttribute('aria-expanded')).toBe('false');
    await picker.press('ArrowDown');
    await picker.press('End');
    await picker.press('Enter');
    await page.getByText('下次打开问卷时生效').waitFor();
    await page.getByRole('button',{name:'清理',exact:true}).click();
    await page.getByRole('checkbox',{name:/Cookie/}).check();
    await page.getByRole('button',{name:'返回设置'}).click();
    expect(await page.getByRole('dialog',{name:'设置'}).isVisible()).toBe(true);
    expect(await page.locator('body').getAttribute('data-cleared')).toBeNull();
    await page.getByRole('button',{name:'清理',exact:true}).click();
    const clear = page.getByText('确认清理');
    expect(await clear.isDisabled()).toBe(true);
    await page.getByRole('checkbox',{name:/缓存/}).check();
    await page.getByRole('button',{name:'取消',exact:true}).click();
    expect(await page.locator('body').getAttribute('data-cleared')).toBeNull();
    await page.getByRole('button',{name:'清理',exact:true}).click();
    await page.getByRole('checkbox',{name:/缓存/}).check();
    await clear.click();
    await page.getByText('缓存已清理').waitFor();
    expect(await page.locator('body').getAttribute('data-cleared')).toBe('cache');
    await page.keyboard.press('Escape');
    await page.evaluate(() => (window as any).openSettings());
    await page.getByText('检查更新').waitFor();
    await page.getByRole('button',{name:'关闭设置'}).click();
    const copy = page.getByRole('button', { name: '一键复制' });
    expect(await copy.isDisabled()).toBe(true);
    await page.getByRole('button',{name:'粘贴',exact:true}).click();
    expect(await page.getByLabel('问卷链接').inputValue()).toBe('https://www.wjx.cn/vm/Test.aspx?track=1');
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
    await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();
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
