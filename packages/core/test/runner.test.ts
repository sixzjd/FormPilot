import { describe, expect, it } from 'vitest';
import type { FieldBinding, FieldSnapshot, FormPlan, FormSnapshot, PageDialog, RunnerBrowser, SubmitAttempt } from '../src/types.js';
import { MAX_AUTO_REFRESHES, PlanRunner } from '../src/runner.js';

const OPEN = Date.UTC(2026, 11, 16, 10, 0, 0);
const BINDINGS: FieldBinding[] = [
  { questionKey: 'q0', label: '学号', kind: 'text', value: '001234' },
  { questionKey: 'q1', label: '姓名', kind: 'text', value: '测试姓名' },
  { questionKey: 'q2', label: '手机号', kind: 'phone', value: '13800000000' },
  { questionKey: 'q3', label: '我已确认符合岗位要求', kind: 'confirm', value: 'yes', confirmedOption: '我已确认符合岗位要求（测试）' },
];

function field(b: FieldBinding, state: Partial<FieldSnapshot> = {}): FieldSnapshot {
  return {
    key: b.questionKey, label: b.label, kind: b.kind, required: true, visible: true, enabled: true,
    ...(b.kind === 'confirm'
      ? { options: [{ id: 'opt', label: b.confirmedOption!, selected: false, enabled: true }] }
      : { value: '' }),
    ...state,
  };
}

function makePlan(overrides: Partial<FormPlan> = {}): FormPlan {
  return {
    id: 'p1', platform: 'tencent_docs', formUrl: 'https://docs.qq.com/form/page/TEST', formId: 'TEST', title: '测试岗位',
    fingerprint: BINDINGS.map(b => ({ label: b.label, kind: b.kind, required: true })),
    bindings: BINDINGS, openAt: OPEN, autoRefreshAtOpen: true,
    submission: { enabled: false },
    ...overrides,
  };
}

const CONFIRM_DIALOG: PageDialog = {
  kind: 'submit_confirm', text: '确认提交你的结果吗？', buttons: ['取消', '确认'],
};

interface State {
  collection: FormSnapshot['collection'];
  login?: FormSnapshot['login'];
  dialogs?: PageDialog[];
  unknownDialog?: boolean;
  canSubmit?: boolean;
  staleValues?: Record<string, string>;
}

class FakeBrowser implements RunnerBrowser {
  calls: string[] = [];
  filled = false;
  submitted = 0;
  state: State;
  reloadHook?: () => void;
  fillFailure?: boolean;
  submitFailure?: boolean;
  confirmFailure?: boolean;
  dialogButtonFailure?: boolean;
  /** True while a confirmation dialog is on screen after clicking submit once. */
  private confirmOpen = false;

  constructor(state: State) {
    this.state = state;
  }

  async snapshot(_plan: FormPlan): Promise<FormSnapshot> {
    const fields = BINDINGS.map(b => {
      if (b.kind === 'confirm') {
        return field(b, b.kind === 'confirm' ? { options: [{ id: 'opt', label: b.confirmedOption!, selected: this.filled && !this.confirmOpen, enabled: true }] } : {});
      }
      return field(b, { value: this.filled ? String(b.value) : (this.state.staleValues?.[b.questionKey] ?? '') });
    });
    return {
      platform: 'tencent_docs', formId: 'TEST', url: 'https://docs.qq.com/form/page/TEST', title: '测试岗位',
      login: this.state.login ?? 'logged_in', collection: this.state.collection, fields,
      dialogs: this.state.dialogs ?? [], unknownDialog: this.state.unknownDialog ?? false,
      canSubmit: this.state.canSubmit ?? (this.state.collection === 'open' || this.confirmOpen),
    };
  }
  async reload() {
    this.calls.push('reload');
    this.reloadHook?.();
  }
  async settle() { this.calls.push('settle'); }
  async fill(_bindings: FieldBinding[]) {
    this.calls.push('fill');
    if (this.fillFailure) throw new Error('input failed');
    this.filled = true;
  }
  async clickSubmit() {
    this.calls.push('clickSubmit');
    if (this.state.collection !== 'open') throw new Error('submit not enabled');
    if (this.submitFailure) throw new Error('connection reset');
    if (this.state.dialogs?.length) {
      this.confirmOpen = true;
      this.state.collection = 'unknown';
      return;
    }
    this.submitted += 1;
    this.state.collection = 'submitted';
  }
  async clickDialogButton(label: string) {
    this.calls.push('clickDialogButton:' + label);
    if (!this.confirmOpen || this.dialogButtonFailure) throw new Error('connection reset');
    if (label === '确认') {
      this.confirmOpen = false;
      this.submitted += 1;
      this.state.collection = 'submitted';
      this.state.dialogs = [];
    }
  }

}

const autoPolicy = {
  enabled: true,
  confirmation: { allowKnownSubmitConfirm: true, expectedText: '确认提交你的结果吗？' },
};

async function runFake(p: FormPlan, b: FakeBrowser, opts: { now?: () => number; waitUntilOpen?: boolean; initialAttempt?: SubmitAttempt; checkpoint?: (a: SubmitAttempt | undefined) => Promise<void> } = {}) {
  const runner = new PlanRunner(p, b, {
    now: opts.now ?? (() => OPEN),
    sleep: async () => undefined,
    settleMs: 0,
    readErrorDelayMs: 0,
    observationMs: 40,
    observationStepMs: 5,
    checkpoint: { saveAttempt: async a => { await opts.checkpoint?.(a); } },
    initialAttempt: opts.initialAttempt,
  });
  const record = await runner.run({ waitUntilOpen: opts.waitUntilOpen ?? false });
  return { record, b };
}

describe('refresh budget', () => {
  it('fills without any reload when already open at open time', async () => {
    const b = new FakeBrowser({ collection: 'open' });
    const { record } = await runFake(makePlan(), b);
    expect(record.status).toBe('awaiting_manual_submit');
    expect(record.refreshes).toBe(0);
    expect(b.calls).not.toContain('reload');
    expect(b.calls.filter(c => c === 'fill')).toHaveLength(1);
  });

  it('never reloads before open time and does not fill', async () => {
    const b = new FakeBrowser({ collection: 'locked' });
    const { record } = await runFake(makePlan(), b, { now: () => OPEN - 1 });
    expect(record.refreshes).toBe(0);
    expect(b.calls).toEqual([]);
    expect(record.status).toBe('scheduled');
  });

  it('reloads at most 3 times after open time while locked, then pauses', async () => {
    const b = new FakeBrowser({ collection: 'locked' });
    const { record } = await runFake(makePlan(), b, { now: () => OPEN + 10 });
    expect(MAX_AUTO_REFRESHES).toBe(3);
    expect(record.refreshes).toBe(3);
    expect(b.calls.filter(c => c === 'reload')).toHaveLength(3);
    expect(b.calls).not.toContain('fill');
    expect(record.status).toBe('paused');
  });

  it('makes 0 refreshes when the user turned auto-refresh off', async () => {
    const b = new FakeBrowser({ collection: 'locked' });
    const { record } = await runFake(makePlan({ autoRefreshAtOpen: false }), b, { now: () => OPEN + 10 });
    expect(record.refreshes).toBe(0);
    expect(b.calls).not.toContain('reload');
    expect(record.status).toBe('paused');
  });

  it('stops refreshing once a reload makes the form open', async () => {
    const b = new FakeBrowser({ collection: 'locked' });
    b.reloadHook = () => { if (b.calls.filter(c => c === 'reload').length === 2) b.state.collection = 'open'; };
    const { record } = await runFake(makePlan(), b, { now: () => OPEN + 5 });
    expect(record.refreshes).toBe(2);
    expect(b.calls.filter(c => c === 'fill')).toHaveLength(1);
    expect(record.status).toBe('awaiting_manual_submit');
  });

  it('never reloads after filling has started', async () => {
    const b = new FakeBrowser({ collection: 'open' });
    b.fillFailure = true;
    const { record } = await runFake(makePlan(), b, { now: () => OPEN + 5 });
    expect(b.calls).not.toContain('reload');
    expect(record.status).toBe('paused');
  });
});

describe('answer safety', () => {
  it('pauses and never overwrites pre-existing different values', async () => {
    const b = new FakeBrowser({ collection: 'open', staleValues: { q0: 'someone else' } });
    const { record } = await runFake(makePlan(), b, { now: () => OPEN });
    expect(b.calls).not.toContain('fill');
    expect(record.status).toBe('paused');
  });

  it('pauses when already matching answers exist: manual mode asks for manual submit without refill', async () => {
    const b = new FakeBrowser({ collection: 'open' });
    b.filled = true;
    const { record } = await runFake(makePlan(), b, { now: () => OPEN });
    expect(b.calls).not.toContain('fill');
    expect(record.status).toBe('awaiting_manual_submit');
  });

  it('manual submission mode never clicks submit and never reloads after fill', async () => {
    const b = new FakeBrowser({ collection: 'open' });
    const { record } = await runFake(makePlan({ submission: { enabled: false } }), b, { now: () => OPEN });
    expect(record.status).toBe('awaiting_manual_submit');
    expect(b.calls.filter(c => c === 'clickSubmit')).toHaveLength(0);
    expect(b.calls).not.toContain('reload');
  });

  it('pauses when login is required', async () => {
    const b = new FakeBrowser({ collection: 'open', login: 'login_required' });
    const { record } = await runFake(makePlan(), b);
    expect(record.status).toBe('paused');
    expect(b.calls).not.toContain('fill');
  });

  it('pauses when a confirm question was not explicitly approved', async () => {
    const p = makePlan();
    p.bindings = p.bindings.map(b => b.kind === 'confirm' ? { ...b, confirmedOption: '', value: '' } : b);
    const b = new FakeBrowser({ collection: 'open' });
    const { record } = await runFake(p, b);
    expect(record.status).toBe('paused');
    expect(b.calls).not.toContain('fill');
  });

  it('pauses when the approved confirm option text is no longer on the page', async () => {
    const p = makePlan();
    p.bindings = p.bindings.map(b => b.kind === 'confirm' ? { ...b, confirmedOption: '另一段同意文字' } : b);
    const b = new FakeBrowser({ collection: 'open' });
    const { record } = await runFake(p, b);
    expect(record.status).toBe('paused');
    expect(b.calls).not.toContain('fill');
  });
});

describe('automatic submission', () => {
  it('submits once in automatic mode without dialog and does not reload', async () => {
    const b = new FakeBrowser({ collection: 'open' });
    const { record } = await runFake(makePlan({ submission: autoPolicy }), b);
    expect(record.status).toBe('submitted');
    expect(b.submitted).toBe(1);
    expect(b.calls.filter(c => c === 'clickSubmit')).toHaveLength(1);
    expect(b.calls).not.toContain('reload');
  });

  it('pauses on an unrecognised dialog after submit instead of clicking a generic confirmation', async () => {
    const b = new FakeBrowser({ collection: 'open', dialogs: [{ ...CONFIRM_DIALOG, text: '请重新阅读并确认其他事项？' }] });
    const p = makePlan({ submission: autoPolicy });
    const { record } = await runFake(p, b);
    expect(record.status).toBe('paused');
    expect(b.calls.filter(c => c.startsWith('clickDialogButton'))).toHaveLength(0);
    expect(b.submitted).toBe(0);
  });

  it('pauses at a confirmation dialog when the user did not approve confirming it', async () => {
    const policy = { enabled: true, confirmation: { allowKnownSubmitConfirm: false, expectedText: '' } };
    const b = new FakeBrowser({ collection: 'open', dialogs: [CONFIRM_DIALOG] });
    const { record } = await runFake(makePlan({ submission: policy }), b);
    expect(record.status).toBe('paused');
    expect(b.calls.filter(c => c.startsWith('clickDialogButton'))).toHaveLength(0);
    expect(b.submitted).toBe(0);
  });

  it('auto-confirms a known dialog and submits exactly once', async () => {
    const b = new FakeBrowser({ collection: 'open', dialogs: [CONFIRM_DIALOG] });
    const { record } = await runFake(makePlan({ submission: autoPolicy }), b);
    expect(record.status).toBe('submitted');
    expect(b.submitted).toBe(1);
    expect(b.calls.filter(c => c === 'clickSubmit')).toHaveLength(1);
    expect(b.calls.filter(c => c.startsWith('clickDialogButton'))).toHaveLength(1);
    expect(b.calls.filter(c => c === 'reload')).toHaveLength(0);
  });

  it('pauses before confirm when the dialog has an extra choice; never touches the choice', async () => {
    const b = new FakeBrowser({ collection: 'open', dialogs: [{ ...CONFIRM_DIALOG, extraChoice: true }] });
    const { record } = await runFake(makePlan({ submission: autoPolicy }), b);
    expect(record.status).toBe('paused');
    expect(record.events.at(-1)?.message).toContain('额外勾选项');
    expect(b.calls.filter(c => c.startsWith('clickDialogButton'))).toHaveLength(0);
    expect(b.calls).toContain('clickSubmit');
    expect(b.submitted).toBe(0);
    // The only browser interaction was the initial submit; there is no API to
    // toggle a dialog choice, so the user decides on the page.
    expect(b.calls.filter(c => /choose|remember|confirm/i.test(c))).toEqual([]);
  });

  it('records unknown result when clicking submit throws and never clicks submit again on resume', async () => {
    const b = new FakeBrowser({ collection: 'open' });
    b.submitFailure = true;
    const saved: SubmitAttempt[] = [];
    const p = makePlan({ submission: autoPolicy });
    const first = await runFake(p, b, { checkpoint: async a => { if (a) saved.push(a); } });
    expect(first.record.status).toBe('unknown_result');
    expect(first.record.attempt?.state).toBe('unknown');

    // Resume with the saved attempt: must never click submit a second time.
    b.submitFailure = false;
    b.state.collection = 'open';
    const second = await runFake(p, b, { initialAttempt: first.record.attempt });
    expect(second.record.status).toBe('unknown_result');
    expect(b.calls.filter(c => c === 'clickSubmit')).toHaveLength(1);
    expect(saved.some(a => a.state === 'in_flight')).toBe(true);
    expect(saved.at(-1)?.state).toBe('unknown');
  });
});

describe('one-plan submission authorization', () => {
  const plan = makePlan({ submission: { enabled: true, autoAgree: true, confirmSubmission: true } });
  it('confirms a standard WPS prompt once without a manually entered string', async () => {
    const browser = new FakeBrowser({ collection: 'open', dialogs: [{ ...CONFIRM_DIALOG, text: '温馨提示提交后不可修改，确定提交？' }] });
    const { record } = await runFake(plan, browser);
    expect(record.status).toBe('submitted');
    expect(browser.calls.filter(c => c === 'clickSubmit')).toHaveLength(1);
    expect(browser.calls.filter(c => c.startsWith('clickDialogButton'))).toHaveLength(1);
  });

  it.each([{ extraChoice: true }, { text: '确定提交并付款吗？' }, { buttons: ['确认','确认'] }])('does not confirm an unsafe prompt %j', async change => {
    let now = OPEN;
    const browser = new FakeBrowser({ collection: 'open', dialogs: [{ ...CONFIRM_DIALOG, ...change }] });
    const { record } = await runFake(plan, browser, { now: () => now++ });
    expect(record.status).toBe('submit_timeout');
    expect(browser.calls.filter(c => c.startsWith('clickDialogButton'))).toHaveLength(0);
    expect(browser.calls.filter(c => c === 'clickSubmit')).toHaveLength(1);
  });

  it.each(['failed', 'timeout', undefined] as const)('reports platform errors or a missing response (%s) without resubmitting', async error => {
    let now = OPEN;
    const browser = new FakeBrowser({ collection: 'open' });
    const read = browser.snapshot.bind(browser);
    browser.snapshot = async p => ({ ...await read(p), submitError: browser.calls.includes('clickSubmit') ? error : undefined });
    browser.clickSubmit = async () => { browser.calls.push('clickSubmit'); };
    const { record } = await runFake(plan, browser, { now: () => now++ });
    expect(record.status).toBe(error === 'failed' ? 'submit_failed' : 'submit_timeout');
    expect(browser.calls.filter(c => c === 'clickSubmit')).toHaveLength(1);
    expect(record.attempt).toBeDefined();
  });
});

it('stops if a WJX follow-up question appears during filling', async () => {
  const b = new FakeBrowser({collection:'open'});
  const original = b.snapshot.bind(b);
  b.snapshot = async plan => {
    const snap = await original(plan);
    snap.platform = 'wjx';
    if (b.filled) snap.fields.push({...snap.fields[0]!,label:'新增问题', key:'q7'});
    return snap;
  };
  const {record} = await runFake(makePlan({platform:'wjx', formUrl:'https://www.wjx.cn/vm/TEST.aspx',submission:autoPolicy}),b);
  expect(b.filled).toBe(true);
  expect(record.status).toBe('paused');
  expect(b.calls).not.toContain('clickSubmit');
});
