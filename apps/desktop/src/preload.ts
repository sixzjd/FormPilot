import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('gah', {
  browser: {
    open: (url: string) => ipcRenderer.invoke('browser:open', url),
    snapshot: () => ipcRenderer.invoke('browser:snapshot'),
    stop: () => ipcRenderer.invoke('browser:stop'),
  },
  plan: {
    start: (plan: unknown) => ipcRenderer.invoke('plan:start', plan),
    stop: () => ipcRenderer.invoke('plan:stop'),
    onEvent: (cb: (event: unknown) => void) => {
      const handler = (_e: unknown, event: unknown) => cb(event);
      ipcRenderer.on('plan:event', handler);
      return () => ipcRenderer.removeListener('plan:event', handler);
    },
    onDone: (cb: (record: unknown) => void) => {
      const handler = (_e: unknown, record: unknown) => cb(record);
      ipcRenderer.on('plan:done', handler);
      return () => ipcRenderer.removeListener('plan:done', handler);
    },
  },
});
