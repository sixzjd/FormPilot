import {
  type FieldBinding,
  type FieldSnapshot,
  type FormPlan,
  type FormSnapshot,
  type RunEvent,
  type RunRecord,
  type RunStatus,
  type RunnerBrowser,
  type SubmitAttempt,
  type Checkpoint,
  type PageDialog,
} from './types.js';
import {
  CONFIRM_BUTTON_LABELS,
  CANCEL_BUTTON_LABELS,
  SUBMIT_CONFIRM_PROMPTS,
} from './patterns.js';

/** Fixed product rule from the approved plan: never expose this as a user setting. */
export const MAX_AUTO_REFRESHES = 3;

export interface RunOptions {
  /** When true, stay scheduled until openAt instead of immediately acting. */
  waitUntilOpen?: boolean;
}

export interface RunnerDeps {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  checkpoint?: Checkpoint;
  emit?: (event: RunEvent) => void;
  signal?: AbortSignal;
  settleMs?: number;
  readErrorDelayMs?: number;
  observationMs?: number;
  observationStepMs?: number;
  initialAttempt?: SubmitAttempt;
  /** Restored count from a previous run of the same form/schedule (never grants extra reloads). */
  initialRefreshes?: number;
  /** Called after each automatic reload increment so the caller can persist the budget. */
  onRefresh?: (refreshes: number) => Promise<void> | void;
}

function sleepReal(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isAborted(signal?: AbortSignal): boolean {
  return !!signal?.aborted;
}

function textOf(field: FieldSnapshot): string {
  if (field.kind === 'confirm' || field.kind === 'single' || field.kind === 'multiple' || field.kind === 'select') {
    return (field.options ?? []).filter(o => o.selected).map(o => o.label).join('|');
  }
  return field.value ?? '';
}

function expectedTextOf(b: FieldBinding): string {
  if (b.kind === 'confirm') return b.confirmedOption ?? '';
  if (b.kind === 'multiple' || b.kind === 'single' || b.kind === 'select') {
    return (Array.isArray(b.value) ? b.value : [b.value]).filter(Boolean).sort().join('|');
  }
  return Array.isArray(b.value) ? b.value.join(',') : String(b.value ?? '');
}

function acceptedOptions(field: FieldSnapshot, b: FieldBinding): string[] {
  const expected = expectedTextOf(b).split('|').filter(Boolean).sort().join('|');
  const opts = field.options ?? [];
  // Exact option labels only: never guess from prefixes or stems.
  if (b.kind === 'confirm') return opts.filter(o => o.label === b.confirmedOption).map(o => o.id);
  if (b.kind === 'multiple') {
    return opts.filter(o => (Array.isArray(b.value) ? b.value : [b.value]).includes(o.label)).map(o => o.id);
  }
  return opts.filter(o => o.label === expected).map(o => o.id);
}

function verifyBindings(plan: FormPlan, snapshot: FormSnapshot): string | null {
  if (snapshot.platform !== plan.platform) return '平台与计划不一致';
  if (snapshot.formId !== plan.formId) return '打开的不是计划中的表单';
  if (snapshot.fields.length !== plan.bindings.length) return '题目数量已变化，已暂停';
  // Bindings carry stable question keys; runtime never assumes question order.
  for (const b of plan.bindings) {
    const byKey = snapshot.fields.filter(f => f.key === b.questionKey);
    if (byKey.length !== 1) return '题目已变化，已暂停';
    const f = byKey[0]!;
    if (f.label !== b.label) return '题目文字已变化，已暂停';
    // The fingerprint was confirmed by the user before scheduling; a newly
    // required or optional question invalidates that confirmation.
    const frozen = plan.fingerprint.find(item => item.label === b.label && item.kind === b.kind);
    if (frozen && frozen.required !== f.required) return '题目的必填要求已变化，已暂停';
    if (b.kind === 'confirm') {
      if (!b.confirmedOption || ((!Array.isArray(b.value) && b.value === '') || (Array.isArray(b.value) && b.value.length === 0))) return '确认题尚未由用户明确勾选，已暂停';
      const match = f.options?.filter(o => o.label === b.confirmedOption) ?? [];
      if (match.length !== 1) return '确认题选项文字已变化，已暂停';
    }
    // Single- and multi-line text are interchangeable text inputs; every
    // other kind must match exactly so a single choice is never treated as
    // free text or vice versa.
    const textLike = (k: string) => k === 'text' || k === 'textarea';
    if (f.kind !== b.kind && !(textLike(f.kind) && textLike(b.kind))) return '题型已变化，已暂停';
    if (!f.visible || !f.enabled) return '题目当前不可填写，等待页面开放';
    if (f.kind === 'confirm' || f.kind === 'single' || f.kind === 'multiple' || f.kind === 'select') {
      const options = f.options ?? [];
      if (b.kind === 'confirm') {
        if (!options.some(o => o.label === b.confirmedOption)) return '确认题选项已变化，已暂停';
      } else {
        const wanted = Array.isArray(b.value) ? b.value : [b.value];
        if (wanted.some(label => !options.some(o => o.label === label))) return '选项文字已变化，已暂停';
        if (b.kind === 'single' && wanted.length !== 1) return '单选题绑定无效，已暂停';
        if (b.kind === 'multiple' && wanted.length === 0) return '多选题绑定无效，已暂停';
      }
    }
  }
  return null;
}

function verifyAnswers(plan: FormPlan, snapshot: FormSnapshot): { ok: boolean; reason?: string } {
  for (const b of plan.bindings) {
    const f = snapshot.fields.find(item => item.key === b.questionKey);
    if (!f) return { ok: false, reason: '题目已变化' };
    if (b.kind === 'confirm') {
      if (textOf(f) !== b.confirmedOption) return { ok: false, reason: '确认题未按批准内容勾选' };
    } else if (b.kind === 'multiple') {
      const got = (f.options ?? []).filter(o => o.selected).map(o => o.label).sort().join('|');
      if (got !== expectedTextOf(b)) return { ok: false, reason: '多选题选中项与预设不一致' };
    } else if (b.kind === 'single' || b.kind === 'select') {
      if (textOf(f) !== expectedTextOf(b)) return { ok: false, reason: '选择题未按预设选中' };
      // Select: value is kept in `value` by adapter, so also check fallback.
    } else if ((f.value ?? '') !== String(b.value ?? '')) {
      return { ok: false, reason: '文本答案回读不一致' };
    }
  }
  return { ok: true };
}

function hasConflictingPreexisting(plan: FormPlan, snapshot: FormSnapshot): boolean {
  for (const b of plan.bindings) {
    const f = snapshot.fields.find(item => item.key === b.questionKey);
    if (!f) continue;
    if (b.kind === 'confirm' || b.kind === 'single' || b.kind === 'multiple' || b.kind === 'select') {
      if ((f.options ?? []).some(o => o.selected) && textOf(f).split('|').some(x => !expectedTextOf(b).split('|').includes(x))) return true;
    } else if ((f.value ?? '') !== '' && (f.value ?? '') !== expectedTextOf(b)) return true;
  }
  return false;
}

function findDialog(snapshot: FormSnapshot, kind: PageDialog['kind']): PageDialog | undefined {
  return snapshot.dialogs.find(d => d.kind === kind);
}

export class PlanRunner {
  private plan: FormPlan;
  private browser: RunnerBrowser;
  private deps: Required<Pick<RunnerDeps, 'now' | 'sleep' | 'settleMs' | 'readErrorDelayMs' | 'observationMs' | 'observationStepMs'>> & RunnerDeps;
  private events: RunEvent[] = [];
  private refreshes = 0;
  private now: number;
  private hasAttempt: boolean;
  private attempt?: SubmitAttempt;
  private checkpoint: Checkpoint;
  private settled = false;

  constructor(plan: FormPlan, browser: RunnerBrowser, deps: RunnerDeps = {}) {
    this.plan = plan;
    this.browser = browser;
    this.deps = {
      ...deps,
      now: deps.now ?? (() => Date.now()),
      sleep: deps.sleep ?? sleepReal,
      settleMs: deps.settleMs ?? 200,
      readErrorDelayMs: deps.readErrorDelayMs ?? 120,
      observationMs: deps.observationMs ?? 30_000,
      observationStepMs: deps.observationStepMs ?? 250,
    };
    this.now = this.deps.now();
    const restored = deps.initialRefreshes ?? 0;
    this.refreshes = Number.isFinite(restored) ? Math.max(0, Math.min(MAX_AUTO_REFRESHES, Math.trunc(restored))) : MAX_AUTO_REFRESHES;
    this.hasAttempt = !!deps.initialAttempt;
    this.attempt = deps.initialAttempt;
    this.checkpoint = deps.checkpoint ?? { saveAttempt: async () => undefined };
  }

  private emit(status: RunStatus, message: string, data?: RunEvent['data']): void {
    const event: RunEvent = { at: this.now, status, message, ...(data ? { data } : {}) };
    this.events.push(event);
    this.deps.emit?.(event);
  }

  private record(): RunRecord {
    const last = this.events.at(-1);
    return {
      planId: this.plan.id,
      status: last?.status ?? 'scheduled',
      events: [...this.events],
      refreshes: this.refreshes,
      ...(this.attempt ? { attempt: this.attempt } : {}),
      updatedAt: this.now,
    };
  }

  private async waitForOpen(): Promise<boolean> {
    const target = this.plan.openAt;
    this.emit('scheduled', '已设置开放时间，等待到点');
    while (this.now < target) {
      if (this.deps.signal?.aborted) return false;
      const remaining = target - this.now;
      await this.deps.sleep(Math.min(remaining, 1000));
      this.now = this.deps.now();
    }
    return !this.deps.signal?.aborted;
  }

  private async pause(message: string, status: RunStatus = 'paused'): Promise<RunRecord> {
    this.emit(status, message);
    return this.record();
  }

  private async observe(): Promise<FormSnapshot> {
    this.now = this.deps.now();
    await this.browser.settle();
    this.now = this.deps.now();
    return this.browser.snapshot(this.plan);
  }

  async run(options: RunOptions = { waitUntilOpen: false }): Promise<RunRecord> {
    this.now = this.deps.now();
    this.emit('scheduled', '计划已建立');
    if (options.waitUntilOpen && this.now < this.plan.openAt) {
      if (!(await this.waitForOpen())) return this.pause('已停止，计划未执行');
    }
    if (this.now < this.plan.openAt) {
      this.emit('scheduled', '尚未到开放时间，不执行刷新或填写');
      return this.record();
    }

    // A persisted submission attempt means a submit click may have been sent.
    // Never automatically resubmit; only report what the page currently shows.
    if (this.hasAttempt) {
      let snap: FormSnapshot | undefined;
      try { snap = await this.observe(); } catch { snap = undefined; }
      if (snap && snap.collection === 'submitted') {
        if (this.attempt) this.attempt = { ...this.attempt, state: 'submitted' };
        await this.checkpoint.saveAttempt(this.attempt);
        this.emit('submitted', '页面显示已提交');
        return this.record();
      }
      if (snap) {
        // A confirmation dialog means the first click happened but final submit was not proven.
        if (this.attempt) this.attempt = { ...this.attempt, state: 'unknown' };
        await this.checkpoint.saveAttempt(this.attempt);
      }
      this.emit('unknown_result', '已有提交尝试，但无法确认提交成功；不自动重试，请查看网页');
      return this.record();
    }

    if (this.deps.signal?.aborted) return this.pause('已停止');

    this.emit('waiting', '正在核对页面状态');
    let snapshot = await this.observe();

    if (snapshot.unknownDialog) return this.pause('检测到未识别或变化的弹窗，已暂停，请人工处理');
    if (snapshot.login !== 'logged_in') return this.pause('请在问卷窗口登录，再重新启动计划');
    if (snapshot.dialogs.some(d => d.kind === 'other')) return this.pause('检测到其他弹窗，已暂停，请人工处理');
    if (snapshot.collection === 'closed') return this.pause('页面显示收集已结束、已满或已暂停，无法继续');
    if (snapshot.collection === 'submitted') return this.pause('页面显示你已提交过，未再次填写', 'submitted');

    const isLocked = () => snapshot.collection === 'locked' || snapshot.collection === 'unknown';
    if (snapshot.collection === 'locked' || snapshot.collection === 'unknown') {
      if (!this.plan.autoRefreshAtOpen) return this.pause('到点后页面仍未开放，自动刷新已关闭，已暂停');
      while (isLocked() && this.refreshes < MAX_AUTO_REFRESHES) {
        if (this.deps.signal?.aborted) return this.pause('已停止');
        this.refreshes += 1;
        try { await this.deps.onRefresh?.(this.refreshes); } catch { return this.pause('无法保存刷新次数，已暂停，避免重启后突破刷新上限'); }
        this.emit('refreshing', `到点后页面仍未开放，正在重新加载页面（第 ${this.refreshes}/${MAX_AUTO_REFRESHES} 次）`);
        try {
          await this.browser.reload();
        } catch {
          return this.pause('重新加载页面失败，已暂停，请人工核对');
        }
        await this.deps.sleep(this.deps.settleMs);
        try {
          snapshot = await this.observe();
        } catch {
          snapshot = undefined as unknown as FormSnapshot;
        }

        if (!snapshot) return this.pause('刷新后无法读取页面，已暂停');
        if (this.deps.signal?.aborted) return this.pause('已停止');
        if (snapshot.unknownDialog) return this.pause('检测到未识别弹窗，已暂停，请人工处理');
        if (snapshot.login !== 'logged_in') return this.pause('需要登录，已暂停，请人工处理');
        if (snapshot.dialogs.some(d => d.kind === 'other')) return this.pause('检测到其他弹窗，已暂停');
        if (snapshot.collection === 'closed') return this.pause('页面显示收集已结束、已满或已暂停');
        if (snapshot.collection === 'submitted') return this.pause('页面显示你已提交过，未再次填写', 'submitted');
        if (snapshot.collection === 'open') break;
      }
      if (snapshot.collection !== 'open') {
        return this.pause(this.plan.autoRefreshAtOpen
          ? '自动刷新已达 3 次，页面仍未开放，已停止刷新，请人工核对'
          : '页面尚未开放，已暂停');
      }
    }

    // Past this point the page is open: no more reloads are permitted.
    const mismatch = verifyBindings(this.plan, snapshot);
    if (mismatch) return this.pause(mismatch);
    if (hasConflictingPreexisting(this.plan, snapshot)) {
      return this.pause('问卷里已有不同的答案，请核对后再继续');
    }

    const existing = verifyAnswers(this.plan, snapshot);
    if (!existing.ok) {
      if (this.deps.signal?.aborted) return this.pause('已停止');
      this.emit('filling', '正在填写并核对答案');
      try {
        await this.browser.fill(this.plan.bindings);
      } catch {
        return this.pause('填写过程中出现异常，已暂停，请人工核对');
      }
      // Confirm question needs explicit click verified; single/multiple handled by adapters.
      for (const b of this.plan.bindings) {
        if (this.deps.signal?.aborted) return this.pause('已停止');
        if (b.kind === 'confirm' || b.kind === 'single' || b.kind === 'multiple' || b.kind === 'select') {
          const before = this.browser.snapshot ? await this.browser.snapshot(this.plan).catch(() => null) : null;
          if (before) {
            const changed = verifyBindings(this.plan, before);
            if (changed) return this.pause(changed);
          }
          const fBefore = before?.fields.find(f => f.key === b.questionKey);
          if (!fBefore) return this.pause('填写后无法读取页面，已暂停');
          const targets = acceptedOptions(fBefore, b);
          if (targets.length === 0) return this.pause('选项文字已变化，已暂停');
          for (const id of targets) {
            const current = await this.browser.snapshot(this.plan);
            const changed = verifyBindings(this.plan, current);
            if (changed) return this.pause(changed);
            const cur = current.fields.find(f => f.key === b.questionKey);
            if (!cur || !acceptedOptions(cur, b).includes(id)) return this.pause('选项文字已变化，已暂停');
            const o = cur?.options?.find(x => x.id === id);
            if (!o?.selected) {
              if (!this.browser.setOption) return this.pause('当前页面不支持可靠点击选项，已暂停');
              try { await this.browser.setOption(b.questionKey, id); } catch { return this.pause('选择确认项失败，已暂停'); }
            }
          }
        }
      }
    } else {
      this.emit('waiting', '答案一致，无需重复填写');
    }

    try {
      snapshot = await this.observe();
    } catch {
      return this.pause('填写后无法读取页面，已暂停，请人工核对');
    }
    const changed = verifyBindings(this.plan, snapshot);
    if (changed) return this.pause(changed);
    const verified = verifyAnswers(this.plan, snapshot);
    if (!verified.ok) return this.pause('回读核对未通过：' + (verified.reason ?? '页面显示不一致'));

    if (!this.plan.submission.enabled) {
      this.emit('awaiting_manual_submit', '已填好，请在问卷页面核对后提交');
      return this.record();
    }

    if (!snapshot.canSubmit) return this.pause('未找到可用的提交按钮，已暂停');
    return this.submit(snapshot);
  }

  private async finishSubmission(status: RunStatus, message: string): Promise<RunRecord> {
    if (this.attempt) {
      this.attempt = { ...this.attempt, state: status === 'submitted' ? 'submitted' : 'unknown', stage: 'observe_result' };
      await this.checkpoint.saveAttempt(this.attempt);
    }
    this.now = this.deps.now();
    this.emit(status, message);
    return this.record();
  }

  private async submit(snapshot: FormSnapshot): Promise<RunRecord> {
    const policy = this.plan.submission;
    const authorized = policy.confirmSubmission === true && policy.autoAgree === true;
    if (this.deps.signal?.aborted) return this.pause('已停止', 'cancelled');
    this.hasAttempt = true;
    this.attempt = {
      id: `${this.plan.id}:${this.now}`, planId: this.plan.id, startedAt: this.now,
      state: 'in_flight', stage: 'click_submit',
    };
    await this.checkpoint.saveAttempt(this.attempt);
    if (this.deps.signal?.aborted) return this.pause('已停止', 'cancelled');
    this.emit('confirming', '答案已核对，正在提交');
    const deadline = this.deps.now() + this.deps.observationMs;
    const timeout = () => this.finishSubmission('submit_timeout', '未收到明确结果，可能已提交，请在问卷页面核对。');
    // Navigation can interrupt a click even when the server received it.
    // Never repeat either click. Observe the same submission until the deadline.
    try { await this.untilDeadline(this.browser.clickSubmit(), deadline); }
    catch {
      if (!authorized) return this.finishSubmission('unknown_result', '点击提交后连接异常，结果未知；不会自动重试，请手动查看');
    }
    let confirmed = false;
    let notified = false;
    while (this.deps.now() < deadline) {
      if (this.deps.signal?.aborted) return this.finishSubmission('unknown_result', '已停止等待，提交结果请在问卷页面核对。');
      let page: FormSnapshot | undefined;
      try { page = await this.untilDeadline(this.browser.snapshot(this.plan), deadline); }
      catch { /* page may still be navigating */ }
      if (page && page.platform === snapshot.platform) {
        if (page.submitError === 'timeout') return timeout();
        if (page.submitError === 'failed' || page.collection === 'closed') {
          return this.finishSubmission('submit_failed', '问卷未接受本次提交，请查看页面提示。');
        }
        if (page.collection === 'submitted' && !page.unknownDialog) {
          return this.finishSubmission('submitted', '页面显示已提交');
        }
        const dialog = findDialog(page, 'submit_confirm');
        if (dialog && !confirmed && !notified) {
          const label = confirmLabelsOf(dialog)[0];
          const exact = policy.confirmation?.allowKnownSubmitConfirm && dialog.text === policy.confirmation.expectedText
            && SUBMIT_CONFIRM_PROMPTS.some(p => dialog.text.includes(p));
          const simple = authorized && plainSubmitPrompt(dialog);
          if (label && !dialog.extraChoice && !page.unknownDialog && page.dialogs.length === 1 &&
              page.formId === snapshot.formId && (simple || exact)) {
            this.attempt = { ...this.attempt, stage: 'confirm_dialog' };
            await this.checkpoint.saveAttempt(this.attempt);
            if (this.deps.signal?.aborted) return this.finishSubmission('unknown_result', '已停止，未自动确认。');
            if (this.deps.now() >= deadline) return timeout();
            confirmed = true;
            this.emit('confirming', '正在确认提交');
            try { await this.untilDeadline(this.browser.clickDialogButton(label, dialog.text, page.url), deadline); }
            catch {
              if (!authorized) return this.finishSubmission('unknown_result', '点击确认后连接异常，结果未知；不会自动重试，请手动查看');
            }
            continue;
          }
          if (!authorized) return this.finishSubmission('paused', dialog.extraChoice
            ? '提交确认弹窗含额外勾选项，已暂停等待人工处理' : '请在问卷窗口核对并确认提交。');
        }
        if ((dialog && !confirmed) || page.unknownDialog || page.dialogs.some(d => d.kind === 'other')) {
          if (!authorized) return this.finishSubmission('unknown_result', '出现其他弹窗，结果未知；请手动查看');
          if (!notified) this.emit('confirming', '请在问卷窗口处理弹窗，助手正在等待结果。');
          notified = true;
        }
      }
      const remaining = deadline - this.deps.now();
      if (remaining > 0) await this.deps.sleep(Math.min(this.deps.observationStepMs, remaining));
    }
    return timeout();
  }

  private async untilDeadline<T>(operation: Promise<T>, deadline: number): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([operation, new Promise<undefined>(resolve => {
        timer = setTimeout(() => resolve(undefined), Math.max(0, deadline - this.deps.now()));
      })]);
    } finally { clearTimeout(timer); }
  }
}

// A one-plan grant covers only a plain submission question, never an
// unrelated prompt that happens to contain the words 确认提交.
function plainSubmitPrompt(dialog: PageDialog): boolean {
  const text = dialog.text.replace(/[\s，,。！？!?：:、]/g, '');
  return /^(?:温馨提示|提示|提交确认)?(?:提交后(?:将)?(?:不可|无法|不能)(?:再)?修改)?(?:是否确认|是否确定|确认要|确定要|确定|确认|是否)提交(?:你的结果|您的结果|问卷|表单|答案|本次填写的内容)?(?:吗|么)?$/.test(text)
    && dialog.buttons.every(b => CONFIRM_BUTTON_LABELS.includes(b) || CANCEL_BUTTON_LABELS.includes(b));
}

const CONFIRM_APPROVAL_LABELS = CONFIRM_BUTTON_LABELS;


function confirmLabelsOf(dialog: PageDialog): string[] {
  const labels = dialog.buttons.filter(b => CONFIRM_APPROVAL_LABELS.includes(b) || b === '确认提交');
  const unique = [...new Set(labels)];
  // Only an unambiguous single positive button is acceptable.
  return unique.length === 1 && dialog.buttons.filter(b => unique.includes(b)).length === 1 ? unique : [];
}
