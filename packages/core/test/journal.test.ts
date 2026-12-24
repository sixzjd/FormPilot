import { describe, expect, it } from 'vitest';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TaskJournal } from '../src/journal.js';

describe('TaskJournal', () => {
  it('persists an attempt before the browser click returns and survives a restart', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gah-journal-'));
    try {
      const journal = new TaskJournal(dir);
      await journal.writeAttempt({ planId: 'plan-1', attempt: { id: 'plan-1:1', planId: 'plan-1', startedAt: 1, state: 'in_flight', stage: 'click_submit' } });
      const reloaded = new TaskJournal(dir);
      const loaded = await reloaded.readAttempt('plan-1');
      expect(loaded?.state).toBe('in_flight');
      expect(loaded?.stage).toBe('click_submit');
      expect((await readdir(dir)).join(' ')).not.toContain('13800000000');
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it('records an unknown result and never silently clears a prior attempt', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gah-journal-'));
    try {
      const journal = new TaskJournal(dir);
      await journal.writeAttempt({ planId: 'p1', attempt: { id: 'a1', planId: 'p1', startedAt: 3, state: 'unknown', stage: 'observe_result' } });
      await expect(journal.writeAttempt({ planId: 'p1', attempt: undefined })).rejects.toThrow('不会清除');
      expect((await new TaskJournal(dir).readAttempt('p1'))?.state).toBe('unknown');
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
