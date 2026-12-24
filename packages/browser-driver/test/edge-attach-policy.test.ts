import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';

const root = join(import.meta.dirname, '..', '..', '..');
const driver = readFileSync(join(import.meta.dirname, '..', 'src', 'index.ts'), 'utf8');
const main = readFileSync(join(root, 'apps/desktop/src/main.ts'), 'utf8');
const smoke = readFileSync(join(root, 'scripts/ui-smoke.mjs'), 'utf8');

describe('simple browser mode', () => {
  it('does not ship the old port-file/attach machinery in the browser driver or desktop main', () => {
    for (const forbidden of ['AttachedBrowser', 'DevToolsActivePort', 'parseDevToolsActivePort', 'existingEdgeUserDataDir', 'readPortFile']) {
      expect(driver).not.toContain(forbidden);
      expect(main).not.toContain(forbidden);
    }
    expect(main).not.toContain('showOpenDialog');
    expect(main).toContain("join(app.getPath('userData'), 'browser-profile')");
    expect(main).toContain('DedicatedBrowser.launch({ profileDir: dir })');
    expect(driver).toContain("chromium.launchPersistentContext(opts.profileDir");
  });

  it('finds an installed common browser, preferring Chrome/Edge/Chromium but not requiring either one', async () => {
    const { findDedicatedBrowser } = await import('../src/index.js');
    const found = findDedicatedBrowser();
    if (process.platform === 'darwin') {
      const candidates = [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
      ];
      const installed = candidates.filter(c => existsSync(c));
      if (installed.length) expect(installed).toContain(found);
    }
    // CI/Linux may have no GUI browser: the app must give a simple actionable message rather than crash.
    expect(typeof found).toBe('string');
  });

  it('dedicated browser smoke uses the app-owned profile and never asks for port-file access', () => {
    expect(smoke).toContain('GAH_LOCAL_TEST');
    // Smoke launches only the app under test; in normal + local flows there is no picker.
    expect(main).not.toContain('选择 Edge 调试端口文件');
    expect(main).not.toContain('edge://inspect');
  });

  it('opens the Tencent Docs fill route while retaining parameters and explicit routes', async () => {
    const { formEntryUrl } = await import('../src/navigate.js');
    const url = 'https://docs.qq.com/form/page/abc?src=1';
    expect(formEntryUrl(url)).toBe(url + '#/fill');
    expect(formEntryUrl(url + '#/result')).toBe(url + '#/result');
    expect(formEntryUrl('https://wj.qq.com/s2/123/x')).toBe('https://wj.qq.com/s2/123/x');
  });
});
