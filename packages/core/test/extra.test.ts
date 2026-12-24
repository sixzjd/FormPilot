import { describe, expect, it } from 'vitest';
import { PlanRunner } from '../src/runner.js';
import type { FieldBinding, FormPlan, FormSnapshot, RunnerBrowser, SubmitAttempt } from '../src/types.js';

const T = Date.UTC(2026, 0, 1, 10, 0, 0);
const binds: FieldBinding[] = [
  { questionKey: 'q0', label: '姓名', kind: 'text', value: '测试' },
  { questionKey: 'q1', label: '学历', kind: 'single', value: '本科' },
  { questionKey: 'q2', label: '爱好', kind: 'multiple', value: ['读书', '运动'] },
];
const dialogPolicy = { enabled: true, confirmation: { allowKnownSubmitConfirm: true, expectedText: '确认提交你的结果吗？' } };

function plan(over: Partial<FormPlan> = {}): FormPlan {
  return { id: 'p1', platform: 'tencent_docs', formUrl: 'https://docs.qq.com/form/page/T', formId: 'T', title: '测试',
    fingerprint: binds.map(b => ({ label: b.label, kind: b.kind, required: true })), bindings: binds,
    openAt: T, autoRefreshAtOpen: true, submission: { enabled: false }, ...over };
}

class CustomPage implements RunnerBrowser {
  calls: string[] = [];
  open = true;
  login: FormSnapshot['login'] = 'logged_in';
  collection: FormSnapshot['collection'] = 'open';
  dialogs: FormSnapshot['dialogs'] = [];
  unknown = false;
  canSubmit = false;
  selectedSingle: string | null = null;
  selectedMulti: string[] = [];
  text = '';
  failAt: Record<string, boolean> = {};
  onReload?: () => void;
  onSubmit?: () => void;
  constructor(extra: Partial<FormSnapshot> = {}) { Object.assign(this, extra); if (extra.unknownDialog !== undefined) this.unknown = extra.unknownDialog; }
  async snapshot(_p: FormPlan): Promise<FormSnapshot> {
    return { platform: 'tencent_docs', formId: 'T', url: 'https://docs.qq.com/form/page/T', title: '测试', login: this.login,
      collection: this.collection, dialogs: this.dialogs, unknownDialog: this.unknown, canSubmit: this.canSubmit || this.collection === 'open',
      fields: [
        { key: 'q0', label: '姓名', kind: 'text', required: true, visible: true, enabled: true, value: this.text },
        { key: 'q1', label: '学历', kind: 'single', required: true, visible: true, enabled: true, options: ['本科', '硕士'].map(l => ({ id: l, label: l, selected: this.selectedSingle === l, enabled: true })) },
        { key: 'q2', label: '爱好', kind: 'multiple', required: true, visible: true, enabled: true, options: ['读书', '运动', '游戏'].map(l => ({ id: l, label: l, selected: this.selectedMulti.includes(l), enabled: true })) },
      ] };
  }
  async reload() { this.calls.push('reload'); if (this.failAt.reload) throw new Error('net'); this.onReload?.(); }
  async settle() {}
  async fill(bs: FieldBinding[]) {
    this.calls.push('fill');
    if (this.failAt.fill) throw new Error('fillfail');
    for (const b of bs) if (b.kind === 'text') this.text = String(b.value);
  }
  async setOption(k: string, id: string) {
    this.calls.push('option:' + k + ':' + id);
    if (k === 'q1' && id === '本科') this.selectedSingle = id;
    if (k === 'q2' && !this.selectedMulti.includes(id)) this.selectedMulti.push(id);
  }
  async clickSubmit() { this.calls.push('submit'); if (this.failAt.submit) throw new Error('net'); this.onSubmit?.(); }
  async clickDialogButton(l: string) { this.calls.push('dialog:' + l); }
}

async function go(p: FormPlan, b: RunnerBrowser, extra: { attempt?: SubmitAttempt; wait?: boolean; now?: number } = {}) {
  return new PlanRunner(p, b, { now: () => extra.now ?? T, sleep: async () => undefined, settleMs: 0, readErrorDelayMs: 0, observationMs: 10, observationStepMs: 2, initialAttempt: extra.attempt }).run({ waitUntilOpen: extra.wait ?? false });
}

describe('extra safety', () => {
  it('supports text, single and multiple questions, clicking options until selected', async () => {
    const b = new CustomPage();
    const r = await go(plan(), b);
    expect(r.status).toBe('awaiting_manual_submit');
    expect(b.text).toBe('测试');
    expect(b.selectedSingle).toBe('本科');
    expect(b.selectedMulti).toEqual(['读书', '运动']);
    expect(b.calls).not.toContain('submit');
  });

  it('pauses when options cannot be selected', async () => {
    const b = new CustomPage();
    b.setOption = undefined as never;
    const r = await go(plan(), b);
    expect(r.status).toBe('paused');
    expect(r.events.at(-1)?.message).toContain('不支持');
  });

  it('pauses on reload failure without consuming a retry loop', async () => {
    const b = new CustomPage({ collection: 'closed' });
    b.collection = 'locked';
    b.failAt.reload = true;
    const r = await go(plan(), b, { now: T + 1 });
    expect(r.status).toBe('paused');
    expect(r.refreshes).toBe(1);
    expect(b.calls.filter(c => c === 'reload')).toHaveLength(1);
  });

  it('pauses on fill exception without overwriting and without refresh', async () => {
    const b = new CustomPage();
    b.failAt.fill = true;
    const r = await go(plan(), b);
    expect(r.status).toBe('paused');
    expect(b.calls.filter(c => c === 'reload')).toHaveLength(0);
    expect(b.calls.filter(c => c === 'fill')).toHaveLength(1);
  });

  it('pauses on login expiry after reload without filling', async () => {
    const b = new CustomPage();
    b.collection = 'locked';
    b.onReload = () => { b.login = 'login_required'; b.collection = 'open'; };
    const r = await go(plan(), b, { now: T + 2 });
    expect(r.status).toBe('paused');
    expect(b.calls).not.toContain('fill');
  });

  it('does not fill when unknownDialog is present', async () => {
    const b = new CustomPage({ unknownDialog: true });
    const r = await go(plan(), b);
    expect(r.status).toBe('paused');
    expect(b.calls).not.toContain('fill');
  });

  it('reports submitted from an existing attempt and never re-clicks', async () => {
    const b = new CustomPage({ collection: 'submitted' });
    const r = await go(plan({ submission: dialogPolicy }), b, { attempt: { id: 'a', planId: 'p1', startedAt: T - 1, state: 'in_flight', stage: 'click_submit' } });
    expect(r.status).toBe('submitted');
    expect(b.calls).not.toContain('submit');
    expect(r.attempt?.state).toBe('submitted');
  });

  it('reports unknown from an existing attempt without re-clicking even when open', async () => {
    const b = new CustomPage({ collection: 'open' });
    const r = await go(plan({ submission: dialogPolicy }), b, { attempt: { id: 'a', planId: 'p1', startedAt: T - 1, state: 'in_flight', stage: 'click_submit' } });
    expect(r.status).toBe('unknown_result');
    expect(b.calls.filter(c => c === 'submit')).toHaveLength(0);
  });

  it('never auto-fills a submitted record', async () => {
    const b = new CustomPage({ collection: 'submitted' });
    const r = await go(plan(), b);
    expect(r.status).toBe('submitted');
    expect(b.calls).toEqual([]);
  });

  it('does not exceed 3 reloads even with clock advancing between snapshots', async () => {
    let n = 0; const b = new CustomPage(); b.collection = 'locked';
    const p = plan();
    const r = await new PlanRunner(p, b, { now: () => T + (n++), sleep: async () => undefined, settleMs: 0, observationMs: 5, observationStepMs: 1 }).run();
    expect(r.refreshes).toBe(3);
  });

  it('pauses when a previously confirmed question becomes required', async () => {
    const b = new CustomPage();
    const p = plan();
    // fingerprint above marks every question required; make the page less strict than approved
    b.snapshot = async () => ({ ...(await CustomPage.prototype.snapshot.call(b, p as never)), fields: (await CustomPage.prototype.snapshot.call(b, p as never)).fields.map(f => ({ ...f, required: false })) });
    const r = await go(p, b);
    expect(r.status).toBe('paused');
    expect(r.events.at(-1)?.message).toContain('必填');
    expect(b.calls).not.toContain('fill');
  });
});
