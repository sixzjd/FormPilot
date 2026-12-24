import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import type { SubmitAttempt } from './types.js';
import { MAX_AUTO_REFRESHES } from './runner.js';

export interface AttemptEntry { planId: string; attempt?: SubmitAttempt }

/**
 * Durable submit-attempt journal. An attempt is written synchronously before
 * clicking submit; an existing attempt is never cleared automatically, so a
 * crash/restart cannot make the app forget that a submission may have happened.
 */
export class TaskJournal {
  private dir: string;
  constructor(dir: string) { this.dir = dir; }

  private file(planId: string): string {
    if (!/^[A-Za-z0-9_.:-]+$/.test(planId)) throw new Error('无效的计划编号');
    return join(this.dir, `attempt-${planId}.json`);
  }

  async writeAttempt(entry: AttemptEntry): Promise<void> {
    if (!entry.attempt) throw new Error('不会清除已记录的提交尝试；如需继续，请核对平台结果');
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const tmp = `${this.file(entry.planId)}.${process.pid}.${Date.now()}.tmp`;
    const record = { ...entry.attempt, planId: entry.planId };
    await writeFile(tmp, JSON.stringify(record), { mode: 0o600 });
    await rename(tmp, this.file(entry.planId));
  }

  async readAttempt(planId: string): Promise<SubmitAttempt | undefined> {
    try {
      const raw = JSON.parse(await readFile(this.file(planId), 'utf8')) as SubmitAttempt;
      return raw && typeof raw === 'object' && raw.planId === planId ? raw : undefined;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw new Error('提交尝试记录无法读取；不会自动重试提交');
    }
  }

  private refreshFile(key: string): string {
    if (!/^[A-Za-z0-9_.:-]+$/.test(key)) throw new Error('无效的刷新记录编号');
    return join(this.dir, `refresh-${key}.json`);
  }

  /** Restore how many automatic reloads this form/schedule already consumed. */
  async readRefreshes(key: string): Promise<number> {
    try {
      const raw = JSON.parse(await readFile(this.refreshFile(key), 'utf8')) as { refreshes?: unknown };
      const n = raw?.refreshes;
      return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= MAX_AUTO_REFRESHES ? n : MAX_AUTO_REFRESHES;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return 0;
      // A corrupt refresh ledger must never hand out more refreshes than allowed.
      return MAX_AUTO_REFRESHES;
    }
  }

  async writeRefreshes(key: string, refreshes: number): Promise<void> {
    if (!Number.isInteger(refreshes) || refreshes < 0) throw new Error('无效的刷新次数');
    if (refreshes > MAX_AUTO_REFRESHES) throw new Error('无效的刷新次数');
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const tmp = `${this.refreshFile(key)}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, JSON.stringify({ key, refreshes }), { mode: 0o600 });
    await rename(tmp, this.refreshFile(key));
  }
}
