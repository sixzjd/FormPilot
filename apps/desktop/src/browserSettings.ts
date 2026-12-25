import { lstat, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { installedBrowsers } from '@gah/browser-driver';

const names = ['Microsoft Edge', 'Google Chrome', 'Chromium', 'Brave'] as const;
export function browserChoices() {
  const choices = new Map<string, string>();
  for (const file of installedBrowsers()) {
    const name = /msedge|microsoft[ -]edge/i.test(file) ? names[0] :
      /chromium/i.test(file) ? names[2] : /brave/i.test(file) ? names[3] : names[1];
    if (!choices.has(name)) choices.set(name, file);
  }
  return choices;
}

export async function preference(root: string, set?: unknown): Promise<string> {
  const file = join(root, 'browser-choice.txt');
  if (set !== undefined) {
    if (typeof set !== 'string' || (set !== 'auto' && !browserChoices().has(set))) throw new Error('请选择已安装的浏览器。');
    await writeFile(file, set, {mode: 0o600});
    return set;
  }
  const saved = await readFile(file, 'utf8').catch(() => 'auto');
  return browserChoices().has(saved) ? saved : 'auto';
}

async function directory(path: string) {
  const stat = await lstat(path).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e;
    return undefined;
  });
  if (stat?.isSymbolicLink()) throw new Error('浏览器数据路径异常，已停止清理。');
  return stat?.isDirectory();
}

// Only known Chromium storage locations under FormPilot's own closed profiles.
// Never traverse links or delete an entire profile, site storage or submission journal.
export async function clearBrowserData(root: string, scope: unknown) {
  if (scope !== 'cookies' && scope !== 'cache' && scope !== 'both') throw new Error('请选择要清理的数据。');
  const suffixes = ['', 'Google Chrome','Microsoft Edge','Chromium','Brave Browser','chrome.exe','msedge.exe','brave.exe',
    'google-chrome','google-chrome-stable','chromium','chromium-browser','brave','brave-browser','microsoft-edge','microsoft-edge-stable'];
  const profiles: string[] = [];
  for (const suffix of suffixes) {
    const dir = join(root, suffix ? 'browser-profile-' + suffix : 'browser-profile');
    if (!await directory(dir)) continue;
    if (await lstat(join(dir, 'SingletonLock')).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e;
    })) throw new Error('请先关闭独立浏览器，再清理数据。');
    const profile = join(dir, 'Default');
    if (await directory(profile)) profiles.push(profile);
  }
  for (const profile of profiles) {
    if (scope !== 'cache') {
      for (const parent of [profile, join(profile, 'Network')]) {
        if (!await directory(parent)) continue;
        for (const tail of ['', '-journal', '-wal', '-shm']) await rm(join(parent, 'Cookies' + tail), {force:true});
      }
    }
    if (scope !== 'cookies') {
      for (const folder of ['Cache', 'Code Cache', 'GPUCache']) {
        const target = join(profile, folder);
        if (await directory(target)) await rm(target, {recursive:true, force:true});
      }
    }
  }
}
