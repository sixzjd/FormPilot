import { readFile, writeFile } from 'node:fs/promises';
import type { RunRecord } from '@gah/core';

import { defaults, type Preferences } from './preferenceTypes';
export {defaults};
export function validated(value: unknown): Preferences {
  const p = value as Partial<Preferences>;
  if (!p || (p.theme !== 'system' && p.theme !== 'light' && p.theme !== 'dark') ||
      typeof p.notifications !== 'boolean' || typeof p.keepAwake !== 'boolean') throw new Error('设置无效');
  return {theme:p.theme, notifications:p.notifications, keepAwake:p.keepAwake};
}
export async function loadPreferences(file: string) {
  try { return validated(JSON.parse(await readFile(file, 'utf8'))); }
  catch { return {...defaults}; }
}
export async function savePreferences(file: string, raw: unknown) {
  const next = validated(raw);
  await writeFile(file, JSON.stringify(next), { mode:0o600 });
  return next;
}

const messages: Partial<Record<RunRecord['status'], string>> = {
  awaiting_manual_submit: '问卷已填好，请核对后提交。',
  submitted: '问卷已提交成功。',
  submit_failed: '提交失败，请到问卷页面查看原因。',
  submit_timeout: '提交超时，请核对提交记录后再试。',
  unknown_result: '尚未确认提交结果，请查看问卷页面。',
  paused: '计划已暂停，请打开 FormPilot 查看原因。',
};
export function notificationText(status: RunRecord['status']) { return messages[status]; }

type Power = Pick<Electron.PowerSaveBlocker, 'start' | 'stop' | 'isStarted'>;
export function keepAwake(power: Power, enabled: boolean) {
  let id: number | undefined;
  if (enabled) {
    try {
      id = power.start('prevent-app-suspension');
      if (!power.isStarted(id)) id = undefined;
    } catch { id = undefined; }
  }
  return {
    active: id !== undefined,
    release() {
      if (id === undefined) return;
      try { power.stop(id); } catch { /* OS may already be shutting down. */ } finally { id = undefined; }
    },
  };
}
