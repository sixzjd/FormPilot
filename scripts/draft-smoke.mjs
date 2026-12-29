// Exercise real Electron IPC and JSON files in a temporary profile.
// Only the native path pickers and the remote questionnaire are simulated.
import { _electron } from 'playwright-core';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const profile = await mkdtemp(join(tmpdir(), 'formpilot-drafts-'));
const env = { ...process.env, GAH_LOCAL_TEST: '1', GAH_USER_DATA_DIR: profile };
delete env.ELECTRON_RUN_AS_NODE;
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const executable = process.argv[2];
let app;
try {
  app = await _electron.launch({
    env, timeout: 30000,
    ...(executable ? { executablePath: resolve(executable), args: [] } : { args: [process.cwd()] }),
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  await page.locator('header').waitFor();
  await app.evaluate(({ dialog, ipcMain }, dir) => {
    let count = 0;
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: dir + '/' + (++count) + '.json' });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir + '/1.json'] });
    ipcMain.removeHandler('browser:open');
    ipcMain.handle('browser:open', () => ({ snapshot: {
      platform: 'wjx', formId: 'Test', title: '春日读书会', collection: 'open', login: 'logged_in',
      fields: [{ key: 'a', label: '昵称', kind: 'text', visible: true, required: true, enabled: true }],
    }}));
  }, profile);
  const answer = page.getByLabel('昵称');
  const open = page.getByRole('button', { name: '打开问卷', exact: true });
  await page.getByLabel('问卷链接').fill('https://www.wjx.cn/vm/Test.aspx');
  await open.click();
  await answer.fill('小林');
  await page.locator('.draft-tools>button').click();
  await page.locator('#draft-actions').getByText(/^打开…/).waitFor();
  await page.keyboard.press('Escape');
  await page.keyboard.press(mod + '+s');
  await page.getByText('已保存 · 1.json').waitFor();
  await answer.fill('林同学');
  await page.keyboard.press(mod + '+s');
  await page.getByText('已保存 · 1.json').waitFor();
  await answer.fill('小陈');
  await page.keyboard.press('Shift+' + mod + '+s');
  await page.getByText('已保存 · 2.json').waitFor();
  for (const [name, value] of [['1', '林同学'], ['2', '小陈']]) {
    const file = JSON.parse(await readFile(join(profile, name + '.json'), 'utf8'));
    assert.equal(file.questions[0].answer, value);
  }
  await page.locator('#auto-agree').check();
  await page.keyboard.press(mod + '+o');
  await page.getByText(/已打开 1.json/).waitFor();
  assert.equal(await answer.count(), 0);
  await open.click();
  await answer.waitFor();
  assert.equal(await answer.inputValue(), '林同学');
  assert.equal(await page.locator('#auto-agree').isChecked(), false);
  await answer.fill('未保存');
  await page.keyboard.press(mod + '+o');
  await page.getByText('当前答案还没保存').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await answer.inputValue(), '未保存');
  const original = join(profile, '1.json');
  await writeFile(original, 'externally edited');
  await page.keyboard.press(mod + '+s');
  await page.getByText(/原文件已移动/).waitFor();
  assert.equal(await readFile(original, 'utf8'), 'externally edited');
  console.log('DRAFT_SMOKE_PASS', process.platform, 'save, overwrite, save as, restore, cancel, external edit');
} finally {
  await app?.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
