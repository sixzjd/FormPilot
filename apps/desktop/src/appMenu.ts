import { app, BrowserWindow, dialog, ipcMain, Menu, net, shell, type MenuItemConstructorOptions } from 'electron';
import { releases, updateChecker } from './updates.js';

export function installAppMenu(win: BrowserWindow, localTest: boolean) {
  const current = app.getVersion();
  const check = updateChecker(current, (url, init) => net.fetch(String(url), init), async ({ version, failed }) => {
    if (win.isDestroyed()) return;
    const { response } = await dialog.showMessageBox(win, {
      type: failed ? 'warning' : 'info', title: '检查更新',
      message: version ? `发现新版本 FormPilot ${version}` : failed ? '暂时无法检查更新' : '已是最新版本',
      detail: failed ? '无法获取 GitHub 上的版本信息，请稍后再试。' : `当前版本 ${current}`,
      buttons: version ? ['前往下载', '稍后再说'] : failed ? ['查看发布页', '关闭'] : ['好'],
      cancelId: version || failed ? 1 : 0,
    });
    if (response === 0 && (version || failed)) {
      await shell.openExternal(version ? `${releases}/tag/v${version}` : releases);
    }
  });
  const run = (manual: boolean) => { void check(manual).catch(() => {
    if (manual && !win.isDestroyed()) dialog.showErrorBox('检查更新', '无法打开发布页，请稍后再试。');
  }); };
  const openSettings = () => win.webContents.send('settings:open');
  ipcMain.handle('settings:update', () => check(true));
  ipcMain.handle('settings:link', (_event, target: unknown) => {
    if (target !== 'repo' && target !== 'issues') throw new Error('无效链接');
    return shell.openExternal('https://github.com/sixzjd/FormPilot' + (target === 'issues' ? '/issues' : ''));
  });
  const common: MenuItemConstructorOptions[] = [
    { label: '关于 FormPilot', click: () => app.showAboutPanel() },
    { label: '设置…', accelerator: 'CommandOrControl+,', click: openSettings },
    { label: '检查更新…', click: () => run(true) },
  ];
  app.setAboutPanelOptions({ applicationName: 'FormPilot', applicationVersion: current });
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'FormPilot', submenu: [
        ...common, { type: 'separator' }, { role: 'services', label: '服务' }, { type: 'separator' },
        { role: 'hide', label: '隐藏 FormPilot' }, { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '全部显示' }, { type: 'separator' }, { role: 'quit', label: '退出 FormPilot' },
      ] },
      { role: 'editMenu', label: '编辑' }, { role: 'viewMenu', label: '显示' }, { role: 'windowMenu', label: '窗口' },
    ]));
  } else {
    win.removeMenu();
  }
  if (!localTest) win.webContents.once('did-finish-load', () => run(false));
}
