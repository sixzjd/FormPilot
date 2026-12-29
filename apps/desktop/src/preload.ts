import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('gah', {
  platform: process.platform,
  draft: {
    open: () => ipcRenderer.invoke("draft:open"),
    save: (data:unknown,id?:string) => ipcRenderer.invoke("draft:save",data,id),
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    save: (prefs: unknown) => ipcRenderer.invoke('settings:save', prefs),
    choose: (name: string) => ipcRenderer.invoke('settings:choose', name),
    clear: (scope: string) => ipcRenderer.invoke('settings:clear', scope),
    update: () => ipcRenderer.invoke('settings:update'),
    link: (target: string) => ipcRenderer.invoke('settings:link', target),
    onUpdate: (cb: (state: unknown) => void) => {
      const handler = (_event: unknown, state: unknown) => cb(state);
      ipcRenderer.on('updates:state', handler);
      ipcRenderer.send('updates:ready');
      return () => ipcRenderer.removeListener('updates:state', handler);
    },
    onOpen: (open: () => void) => {
      const handler = () => open();
      ipcRenderer.on('settings:open', handler);
      const shortcut = (event: KeyboardEvent) => {
        const modifier = process.platform === 'darwin' ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
        if (modifier && !event.altKey && !event.shiftKey && event.code === 'Comma') {
          event.preventDefault();
          if (!event.repeat) open();
        }
      };
      window.addEventListener('keydown', shortcut);
      return () => {
        window.removeEventListener('keydown', shortcut);
        ipcRenderer.removeListener('settings:open', handler);
      };
    },
  },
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
