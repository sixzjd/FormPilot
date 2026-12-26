import { it, expect } from 'vitest';
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import { findDedicatedBrowser } from '@gah/browser-driver';

const executablePath = findDedicatedBrowser();
it.skipIf(!executablePath)('shows update states inside the app and returns to settings without reopening a dismissed check', async () => {
  const bundle = await build({
    entryPoints: ['apps/desktop/src/renderer/main.tsx'], bundle: true, write: false,
    jsx: 'automatic', define: {'process.env.NODE_ENV': '"production"'},
  });
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    await page.setContent('<div id="root"></div>');
    await page.evaluate(() => {
      let notify: (result: object) => void;
      Object.assign(window, {
        deliver: (result: object) => notify({current:'0.1.1',...result}),
        gah: {
          plan: { onEvent: () => () => {}, onDone: () => () => {} },
          settings: {
            get: async () => ({version:'0.1.1',choices:[],selected:'auto'}),
            onOpen: () => () => {},
            onUpdate: (fn: typeof notify) => { notify = fn; return () => {}; },
            update: async () => notify({current:'0.1.1',checking:true}),
            link: async (target:string) => { document.body.dataset.target = target; },
          },
        },
      });
    });
    await page.addScriptTag({content:bundle.outputFiles[0]!.text});
    const deliver = (result: object) => page.evaluate(data => (window as any).deliver(data), result);
    const dialog = page.locator('dialog.update[open]');
    await page.getByRole('button',{name:'设置',exact:true}).click();
    const check = page.getByRole('button',{name:'检查更新'});
    await check.click();
    await dialog.getByText('正在检查更新…').waitFor();
    await dialog.getByText('取消').click();
    await deliver({version:'0.1.2'});
    await check.waitFor();
    expect(await dialog.count()).toBe(0);
    await check.click();
    await deliver({});
    await dialog.getByText('已是最新版本').waitFor();
    await page.keyboard.press('Escape');
    await check.click();
    await deliver({failed:true});
    await dialog.getByRole('button',{name:'重试'}).click();
    await dialog.getByText('正在检查更新…').waitFor();
    await deliver({version:'0.1.2', notes:'<img src=x> 新版说明'});
    expect(await dialog.locator('.release-notes img').count()).toBe(0);
    await dialog.getByText('<img src=x> 新版说明').waitFor();
    await dialog.getByText('前往下载').click();
    expect(await page.locator('body').getAttribute('data-target')).toBe('release');
    await page.getByRole('button',{name:'关闭设置'}).click();
    await deliver({version:'0.1.2'});
    await dialog.getByText('稍后再说').click();
    expect(await page.locator('dialog[open]').count()).toBe(0);
  } finally { await browser.close(); }
});
