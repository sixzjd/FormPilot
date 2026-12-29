import { installDraftFiles } from './draftFiles.js';
import { browserChoices, preference, clearBrowserData } from './browserSettings.js';
import { installAppMenu } from './appMenu.js';
import { formEntryUrl } from '@gah/browser-driver';
import { defaults, keepAwake, loadPreferences, notificationText, savePreferences } from './preferences.js';
import { app, BrowserWindow, ipcMain, nativeTheme, Notification, powerSaveBlocker } from 'electron';
import { join, basename } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { DedicatedBrowser, DedicatedFormPage } from '@gah/browser-driver';
import { normalizeFormUrl, PlanRunner, redactForLog, submissionPolicyError, TaskJournal, type FormPlan, type RunRecord, type SubmitAttempt } from '@gah/core';

const SUPPORTED = new Set(['tencent_docs', 'tencent_survey', 'jinshuju', 'wjx', 'wps_forms']);
// Test-only doorway: never enabled in normal runs. Only loopback http forms are accepted,
// and only when the optional test gate is expressly turned on by the runner.
const LOCAL_TEST = process.env.GAH_LOCAL_TEST === '1';
if (process.env.GAH_USER_DATA_DIR) app.setPath('userData', process.env.GAH_USER_DATA_DIR);
function isLoopbackTestUrl(raw: string): boolean {
  if (!LOCAL_TEST) return false;
  try { const u = new URL(raw); return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost'); } catch { return false; }
}
let mainWindow: BrowserWindow | undefined;
let browser: DedicatedBrowser | undefined;
let activeRun: { controller: AbortController; planId: string; release: () => void } | undefined;
let preferences = defaults;
const settingsFile = join(app.getPath('userData'), 'preferences.json');
if (process.platform === 'win32') app.setAppUserModelId('io.github.sixzjd.formpilot');

function notifyPlan(status: RunRecord['status']) {
  const body = notificationText(status);
  if (!body || LOCAL_TEST || !preferences.notifications || !Notification.isSupported()) return;
  try {
    const note = new Notification({ title: 'FormPilot', body });
    note.on('click', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    });
    note.show();
  } catch { /* The in-app status remains available if the OS denies notifications. */ }
}

function broadcast(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

/**
 * Always open the browser window owned by this app, using a persistent
 * profile under its own data directory. The app never attaches to an
 * everyday browser's session, so no remote-debugging switch, port file or
 * system picker is needed. The user logs in inside this browser window; the
 * browser keeps that login state for that app profile. Application code never
 * reads or copies cookies.
 */
async function ensureBrowser(): Promise<DedicatedBrowser> {
  const choice = await preference(app.getPath('userData'));
  const selected = browserChoices().get(choice);
  if (browser && browserChoice === choice) return browser;
  if (browser) await releaseBrowser();
  const dir = join(app.getPath('userData'), 'browser-profile');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const launched = selected ? await DedicatedBrowser.launch({
    executablePath: selected,
    profileDir: selected === browserChoices().values().next().value ? dir : dir + '-' + basename(selected),
  }) : await DedicatedBrowser.launch({ profileDir: dir });
  browserChoice = choice;
  browser = launched;
  launched.context.once('close', () => {
    if (browser === launched) browser = undefined;
  });
  return launched;
}

/** Close only the app-owned browser window; other browser windows are untouched. */
async function releaseBrowser(): Promise<void> {
  const current = browser;
  browser = undefined;
  if (!current) return;
  await current.close();
}

function validatePlan(raw: unknown): FormPlan {
  if (!raw || typeof raw !== 'object') throw new Error('计划格式无效');
  const p = raw as Partial<FormPlan> & { riskAccepted?: unknown };
  if (p.riskAccepted !== true) throw new Error('请先勾选风险提示。');
  if (typeof p.formUrl !== 'string' || typeof p.openAt !== 'number' || !Number.isFinite(p.openAt)) throw new Error('计划缺少链接或时间');
  if (!Array.isArray(p.bindings) || p.bindings.length === 0 || p.bindings.length > 200) throw new Error('题目绑定格式无效');
  const info = normalizeFormUrl(p.formUrl);
  if (LOCAL_TEST && isLoopbackTestUrl(p.formUrl) && p.platform === 'unknown' && info.platform === 'unknown') {
    // local test fixture only; no real platform is impersonated
  } else if (info.platform === 'unknown' || !SUPPORTED.has(info.platform)) throw new Error('该平台尚未支持');
  if (p.platform !== info.platform) throw new Error('计划平台与链接不一致');
  if (p.submission?.enabled && (p.submission.enabled !== true || p.submission.autoAgree !== true || p.submission.confirmSubmission !== true)) {
    throw new Error('请先勾选协议并确认开启自动提交。');
  }
  const policyErr = submissionPolicyError(p.submission);
  if (policyErr) throw new Error(policyErr);
  return p as FormPlan;
}

let browserChoice = 'auto';
let changingBrowser = false;
async function exclusive<T>(action: () => Promise<T>) {
  if (activeRun || changingBrowser) throw new Error('请等当前操作完成后再试。');
  changingBrowser = true;
  try { return await action(); } finally { changingBrowser = false; }
}

function registerIpc(): void {
  const root = app.getPath('userData');
  ipcMain.handle('settings:get', async () => ({
    preferences, version: app.getVersion(), choices: [...browserChoices().keys()], selected: await preference(root),
  }));
  ipcMain.handle('settings:save', async (_event, raw: unknown) => {
    preferences = await savePreferences(settingsFile, raw);
    nativeTheme.themeSource = preferences.theme;
    return preferences;
  });
  ipcMain.handle('settings:choose', (_e, value: string) => exclusive(() => preference(root, value)));
  ipcMain.handle('settings:clear', (_e, scope: unknown) => exclusive(async () => {
    if (scope !== 'cache' && scope !== 'cookies' && scope !== 'both') throw new Error('请选择要清理的数据。');
    await releaseBrowser();
    await clearBrowserData(root, scope);
  }));
  ipcMain.handle('browser:open', async (_e, rawUrl: unknown) => {
    if (activeRun) throw new Error('已有计划在运行，请先停止');
    if (typeof rawUrl !== 'string' || rawUrl.length > 2048) throw new Error('请粘贴完整的问卷链接。');
    const info = normalizeFormUrl(rawUrl);
    if (!rawUrl.startsWith('https://') && !isLoopbackTestUrl(rawUrl)) throw new Error('请使用 https:// 开头的问卷链接。');
    if (!SUPPORTED.has(info.platform) && !(isLoopbackTestUrl(rawUrl) && info.platform === 'unknown')) throw new Error('暂不支持这个平台，请使用腾讯文档、腾讯问卷、问卷星、金数据或 WPS 表单的填写链接。');
    return exclusive(async () => {
      const b = await ensureBrowser();
      await b.open(formEntryUrl(rawUrl));
      const page = new DedicatedFormPage(b);
      await page.settle();
      const snap = await page.snapshot({} as never);
      if (snap.platform === 'tencent_docs' && /^#\/result(?:[/?]|$)/.test(new URL(snap.url).hash)) {
        return { info, snapshot: { ...snap, error: '当前是统计页，请复制收集表的填写链接，或在浏览器中切换到填写页后点击“刷新”' } };
      }
      return { info, snapshot: snap };
    });
  });

  ipcMain.handle('browser:snapshot', async () => {
    if (!browser) throw new Error('请先打开问卷');
    // Keep form IDs and option labels intact for binding. Redact only log events.
    return new DedicatedFormPage(browser).snapshot({} as never);
  });

  ipcMain.handle('browser:stop', async () => true);

  ipcMain.handle('plan:start', async (_e, raw: unknown) => {
    if (changingBrowser) throw new Error('请等当前操作完成后再试。');
    if (activeRun) throw new Error('已有计划在运行，请先停止');
    const plan = validatePlan(raw);
    const b = browser;
    if (!b) throw new Error('问卷窗口已关闭，请重新打开问卷。');
    await b.current();
    const controller = new AbortController();

    // Key the attempt record by platform + stable form identity, not by a
    // fresh per-launch plan id, so a restart for the same form still sees the
    // earlier submission and never resubmits automatically.
    const formKey = `${plan.platform}_${plan.formId}`.replace(/[^A-Za-z0-9_.-]/g, '_');
    const refreshKey = `${formKey}_${plan.openAt}`;
    const journal = new TaskJournal(join(app.getPath('userData'), 'journal'));
    const priorAttempt = await journal.readAttempt(formKey);
    const priorRefreshes = await journal.readRefreshes(refreshKey);
    if (priorAttempt) {
      broadcast('plan:event', redactForLog({ at: Date.now(), status: 'scheduled', message: '这份问卷已有提交记录，只检查结果，不会再次提交' }));
    }
    if (priorRefreshes > 0) {
      broadcast('plan:event', redactForLog({ at: Date.now(), status: 'scheduled', message: `已恢复此前自动刷新次数：${priorRefreshes} / 3（本次重启不获得额外刷新额度）` }));
    }
    if (activeRun) throw new Error('已有计划在运行，请先停止');
    if (changingBrowser || browser !== b) throw new Error('请重新打开问卷。');
    const runner = new PlanRunner(plan, new DedicatedFormPage(b), {
      signal: controller.signal,
      ...(priorAttempt ? { initialAttempt: priorAttempt } : {}),
      initialRefreshes: priorRefreshes,
      onRefresh: async n => { await journal.writeRefreshes(refreshKey, n); },
      checkpoint: { saveAttempt: async (attempt: SubmitAttempt | undefined) => { if (attempt) await journal.writeAttempt({ planId: formKey, attempt: { ...attempt, planId: formKey } }); } },
      emit: event => broadcast('plan:event', redactForLog(event)),
    });
    const power = keepAwake(powerSaveBlocker, preferences.keepAwake);
    activeRun = { controller, planId: plan.id, release: power.release };
    if (preferences.keepAwake && !power.active) {
      broadcast('plan:event', {status:'scheduled', message:'无法开启防休眠，请保持电脑唤醒。'});
    }
    void runner.run({ waitUntilOpen: true }).then(record => {
      if (!controller.signal.aborted) notifyPlan(record.status);
      broadcast('plan:done', redactForLog(record));
    }).catch(() => {
      if (!controller.signal.aborted) notifyPlan('paused');
      broadcast('plan:done', { planId: plan.id, status: 'paused', refreshes: 0, updatedAt: Date.now(), events: [{ at: Date.now(), status: 'paused', message: '运行异常，已暂停' }] } satisfies RunRecord);
    }).finally(() => { activeRun = undefined; power.release(); });
    return { started: true, keepingAwake: power.active };
  });

  ipcMain.handle('plan:stop', async () => {
    activeRun?.controller.abort();
    activeRun?.release();
    return true;
  });
}

app.whenReady().then(async () => {
  preferences = await loadPreferences(settingsFile);
  nativeTheme.themeSource = preferences.theme;
  registerIpc();
  if (process.platform === 'darwin' && app.dock) {
    try { app.dock.setIcon(join(process.resourcesPath, 'icon.png')); } catch { /* keep default icon if unavailable */ }
  }
  const mac = process.platform === 'darwin';
  const windows = process.platform === 'win32';
  const windowColors = () => nativeTheme.shouldUseDarkColors
    ? { color: '#101b18', symbolColor: '#e7f2ee' }
    : { color: '#f3f6f5', symbolColor: '#1d3330' };
  mainWindow = new BrowserWindow({
    backgroundColor: windowColors().color,
    titleBarStyle: mac || windows ? 'hidden' : 'default',
    ...(mac && { trafficLightPosition: { x: 10, y: 9 } }),
    ...(windows && { titleBarOverlay: { ...windowColors(), height: 32 } }),
    width: 1120, height: 800, minWidth: 570, minHeight: 540, title: 'FormPilot',
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const syncColors = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setBackgroundColor(windowColors().color);
    if (windows) mainWindow.setTitleBarOverlay(windowColors());
  };
  nativeTheme.on('updated', syncColors);
  mainWindow.once('closed', () => nativeTheme.off('updated', syncColors));
  installDraftFiles(mainWindow);
  installAppMenu(mainWindow, LOCAL_TEST);
  void mainWindow.loadFile(join(__dirname, 'renderer', 'index.html'));
  app.on('window-all-closed', () => app.quit());
});

let quitting = false;
app.on('before-quit', event => {
  activeRun?.controller.abort();
  activeRun?.release();
  if (quitting || !browser) return;
  event.preventDefault();
  quitting = true;
  // Give the app-owned browser time to release its profile cleanly. This is
  // independent from any everyday browser the user has open.
  void Promise.race([releaseBrowser().catch(() => undefined), new Promise(resolve => setTimeout(resolve, 3000))])
    .finally(() => app.quit());
});
