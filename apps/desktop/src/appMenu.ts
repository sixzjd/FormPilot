import { app, BrowserWindow, ipcMain, Menu, net, shell, type MenuItemConstructorOptions } from 'electron';
import { releases, updateChecker } from './updates.js';

export function installAppMenu(win: BrowserWindow, localTest: boolean) {
  const current = app.getVersion();
  let releaseUrl = releases;
  const check = updateChecker(current, (url, init) => net.fetch(String(url), init), async result => {
    if (win.isDestroyed()) return;
    releaseUrl = result.version ? `${releases}/tag/v${result.version}` : releases;
    win.webContents.send('updates:state', { current, ...result });
  });
  function manualCheck() {
    if (win.isDestroyed()) return;
    win.webContents.send('updates:state', { current, checking: true });
    void check(true);
  }
  const openSettings = () => win.webContents.send('settings:open');
  ipcMain.handle('settings:update', manualCheck);
  ipcMain.handle('settings:link', (_event, target: unknown) => {
    if (target === 'release') return shell.openExternal(releaseUrl);
    if (target !== 'repo' && target !== 'issues') throw new Error('无效链接');
    return shell.openExternal('https://github.com/sixzjd/FormPilot' + (target === 'issues' ? '/issues' : ''));
  });
  const common: MenuItemConstructorOptions[] = [
    { label: '关于 FormPilot', click: () => app.showAboutPanel() },
    { label: '设置…', accelerator: 'CommandOrControl+,', click: openSettings },
    { label: '检查更新…', click: manualCheck },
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
  if (!localTest) ipcMain.once('updates:ready', () => { void check(false); });
}
