import { afterEach, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import { installAppMenu } from '../../apps/desktop/src/appMenu';

const stub = vi.hoisted(() => ({
  app: { getVersion: () => '0.1.1', setAboutPanelOptions: vi.fn() },
  ipcMain: { handle: vi.fn(), once: vi.fn() },
  net: { fetch: vi.fn() },
  Menu: { buildFromTemplate: vi.fn(), setApplicationMenu: vi.fn() },
  shell: { openExternal: vi.fn() },
}));
vi.mock('electron', () => stub);
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

it.each(['win32','darwin'] as const)('routes %s update requests to the renderer', async platform => {
  vi.spyOn(process,'platform','get').mockReturnValue(platform);
  const send = vi.fn();
  const removeMenu = vi.fn();
  const win = { isDestroyed: () => false, removeMenu, webContents:{send} };
  stub.net.fetch.mockImplementation(async () => Response.json({tag_name:'v0.1.2'}));
  installAppMenu(win as unknown as BrowserWindow, false);
  const ready = stub.ipcMain.once.mock.calls.find(call => call[0] === 'updates:ready')![1];
  ready();
  await vi.waitFor(() => expect(send).toHaveBeenCalledWith('updates:state', {current:'0.1.1', version:'0.1.2'}));
  const settings = stub.ipcMain.handle.mock.calls.find(call => call[0] === 'settings:update')![1];
  const entries = [settings];
  if (platform === 'darwin') {
    const items = stub.Menu.buildFromTemplate.mock.calls[0]![0][0].submenu;
    entries.push(items.find((item:{label:string})=>item.label==='检查更新…').click);
  } else {
    expect(removeMenu).toHaveBeenCalledOnce();
  }
  for (const run of entries) {
    send.mockClear();
    run();
    expect(send).toHaveBeenCalledWith('updates:state', {current:'0.1.1', checking:true});
    await vi.waitFor(() => expect(send).toHaveBeenLastCalledWith('updates:state', {current:'0.1.1', version:'0.1.2'}));
  }
  expect(stub.shell.openExternal).not.toHaveBeenCalled();
});
