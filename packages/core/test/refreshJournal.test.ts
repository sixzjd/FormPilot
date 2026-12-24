import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TaskJournal } from '../src/journal.js';

describe('TaskJournal refresh budget', () => {
  it('persists a per-form/open-time refresh count across restarts', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gah-refresh-'));
    try {
      const journal = new TaskJournal(dir);
      expect(await journal.readRefreshes('tencent_docs_FORM1_1700000000000')).toBe(0);
      await journal.writeRefreshes('tencent_docs_FORM1_1700000000000', 2);
      expect(await new TaskJournal(dir).readRefreshes('tencent_docs_FORM1_1700000000000')).toBe(2);
      // A different schedule for the same form gets a fresh budget.
      expect(await journal.readRefreshes('tencent_docs_FORM1_1700000060000')).toBe(0);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it('never reads more than the maximum while accepting valid stored counts', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gah-refresh-'));
    try {
      const j = new TaskJournal(dir);
      await j.writeRefreshes('k', 3);
      expect(await j.readRefreshes('k')).toBe(3);
      await expect(j.writeRefreshes('k', 99)).rejects.toThrow('无效的刷新次数');
      await expect(j.writeRefreshes('k', -1)).rejects.toThrow('无效');
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});

import { PlanRunner, MAX_AUTO_REFRESHES } from '../src/runner.js';
import type { FormPlan, FormSnapshot, RunnerBrowser } from '../src/types.js';

describe('refresh budget across restarts', () => {
  it('does not grant extra refreshes when resuming with a persisted count', async () => {
    const calls: string[] = [];
    const saves: number[] = [];
    const plan = { id: 'r1', platform: 'unknown', formUrl: 'http://127.0.0.1/f', formId: 'f', title: 't', fingerprint: [], bindings: [], openAt: 0, autoRefreshAtOpen: true, submission: { enabled: false } } as FormPlan;
    const b: RunnerBrowser = {
      async snapshot(): Promise<FormSnapshot> { return { platform: 'unknown', formId: 'f', url: 'http://127.0.0.1/f', title: 't', login: 'logged_in', collection: 'locked', fields: [], dialogs: [], unknownDialog: false, canSubmit: false }; },
      async reload() { calls.push('reload'); },
      async settle() {},
      async fill() {},
      async clickSubmit() {},
      async clickDialogButton() {},
    };
    const rec = await new PlanRunner(plan, b, { initialRefreshes: 2, onRefresh: async n => { saves.push(n); }, sleep: async () => undefined, settleMs: 0 }).run();
    expect(rec.status).toBe('paused');
    expect(rec.refreshes).toBe(MAX_AUTO_REFRESHES);
    expect(calls).toHaveLength(1);
    expect(saves).toEqual([3]);
  });

  it('makes zero refreshes when already at the limit', async () => {
    let reloads = 0;
    const plan = { id: 'r2', platform: 'unknown', formUrl: 'http://127.0.0.1/f', formId: 'f', title: 't', fingerprint: [], bindings: [], openAt: 0, autoRefreshAtOpen: true, submission: { enabled: false } } as FormPlan;
    const b: RunnerBrowser = { async snapshot() { return { platform: 'unknown', formId: 'f', url: '', title: 't', login: 'logged_in', collection: 'locked', fields: [], dialogs: [], unknownDialog: false, canSubmit: false }; }, async reload() { reloads += 1; }, async settle() {}, async fill() {}, async clickSubmit() {}, async clickDialogButton() {} };
    const rec = await new PlanRunner(plan, b, { initialRefreshes: 3, sleep: async () => undefined }).run();
    expect(rec.status).toBe('paused');
    expect(rec.refreshes).toBe(3);
    expect(reloads).toBe(0);
  });
});
