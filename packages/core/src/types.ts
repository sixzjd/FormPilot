/**
 * Shared domain contracts. The core state machine is pure TypeScript and does
 * not import Electron, Playwright, or React.
 */

export type Platform =
  | 'tencent_docs'
  | 'tencent_survey'
  | 'jinshuju'
  | 'wjx'
  | 'wps_forms'
  | 'unknown';

export type FieldKind =
  | 'text'
  | 'textarea'
  | 'phone'
  | 'single'
  | 'multiple'
  | 'select'
  | 'confirm';

export interface OptionSnapshot {
  id: string;
  label: string;
  selected: boolean;
  enabled: boolean;
}

export interface FieldSnapshot {
  /** Stable per-form identity, derived from question structure, never a random DOM id. */
  key: string;
  label: string;
  kind: FieldKind;
  required: boolean;
  options?: OptionSnapshot[];
  /** Existing non-empty value read from the page (text kinds only). */
  value?: string;
  visible: boolean;
  enabled: boolean;
}

export type LoginState = 'logged_in' | 'login_required' | 'unknown';
export type CollectionState = 'locked' | 'open' | 'closed' | 'submitted' | 'unknown';
export type DialogKind =
  | 'submit_confirm'
  | 'collection_not_started'
  | 'submitted_notice'
  | 'other';

export interface PageDialog {
  kind: DialogKind;
  /** Visible text, used to check that a previously observed dialog is unchanged. */
  text: string;
  buttons: string[];
  /** True if the dialog contains an extra checkbox or choice; the helper never changes it. */
  extraChoice?: boolean;
}

export interface FormSnapshot {
  platform: Platform;
  formId: string;
  url: string;
  title: string;
  login: LoginState;
  collection: CollectionState;
  fields: FieldSnapshot[];
  dialogs: PageDialog[];
  /** A visible modal/dialog we do not recognise. Any such dialog blocks automation. */
  unknownDialog: boolean;
  /** True only when an explicit submit control is visible and enabled. */
  canSubmit: boolean;
  submitError?: 'failed' | 'timeout';
  /** Candidate open times detected in visible page text; user may edit before starting. */
  openTimeHints?: { raw: string; at: number; hasYear: boolean }[];
}

/** A single answer the user bound to one question before scheduling. */
export interface FieldBinding {
  questionKey: string;
  label: string;
  kind: FieldKind;
  value: string | string[];
  /** Required for `confirm` questions; the full option label the user explicitly approved. */
  confirmedOption?: string;
}

export interface DialogPolicy {
  /** User explicitly approved clicking the known submit-confirmation dialog. */
  allowKnownSubmitConfirm: boolean;
  /** Expected visible message of the confirmation dialog. Empty means not approved. */
  expectedText: string;
}

export interface AutoSubmitPolicy {
  /** False means manual submission: the helper must never click submit. */
  enabled: boolean;
  /** Only a dialog matching these expectations can be confirmed automatically. */
  confirmation?: DialogPolicy;
  autoAgree?: boolean;
  /** One-plan authorization to confirm a plain submission prompt. */
  confirmSubmission?: boolean;
}

export interface FormPlan {
  id: string;
  platform: Platform;
  formUrl: string;
  formId: string;
  title: string;
  /** Ordered question fingerprints for the title and question list at binding time. */
  fingerprint: { label: string; kind: FieldKind; required: boolean }[];
  bindings: FieldBinding[];
  /** Single absolute instant; timezone conversion is done when the user enters the time. */
  openAt: number;
  /** User choice: after open time, while the page is still locked and the user has not stopped the plan, reload continuously until open. */
  autoRefreshAtOpen: boolean;
  submission: AutoSubmitPolicy;
}

export type RunStatus =
  | 'scheduled'
  | 'waiting'
  | 'refreshing'
  | 'filling'
  | 'awaiting_manual_submit'
  | 'confirming'
  | 'submitted'
  | 'submit_failed'
  | 'submit_timeout'
  | 'paused'
  | 'unknown_result'
  | 'cancelled';

export interface RunEvent {
  at: number;
  status: RunStatus;
  message: string;
  /** Non-sensitive counters, e.g. refreshes, attempt id. */
  data?: Record<string, number | string | boolean>;
}

export interface SubmitAttempt {
  id: string;
  planId: string;
  startedAt: number;
  state: 'in_flight' | 'submitted' | 'unknown';
  /** Which step the app was performing; never contains answers. */
  stage: 'click_submit' | 'confirm_dialog' | 'observe_result';
}

export interface RunRecord {
  planId: string;
  status: RunStatus;
  events: RunEvent[];
  refreshes: number;
  attempt?: SubmitAttempt;
  updatedAt: number;
}

/** Capability surface used by the state machine. Adapters and Playwright implement it. */
export interface RunnerBrowser {
  snapshot(plan: FormPlan): Promise<FormSnapshot>;
  reload(): Promise<void>;
  /** Wait for DOM to settle after navigation/reload. */
  settle(): Promise<void>;
  fill(bindings: FieldBinding[]): Promise<void>;
  /** Click an option by field key and option id, then re-read is done through snapshot. */
  setOption?(questionKey: string, optionId: string): Promise<void>;
  clickSubmit(): Promise<void>;
  /** Click a dialog button by its exact visible label. */
  clickDialogButton(label: string, expectedText?: string, expectedUrl?: string): Promise<void>;
}

export interface Checkpoint {
  saveAttempt(attempt: SubmitAttempt | undefined): Promise<void>;
}

export interface RunDependencies {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  checkpoint?: Checkpoint;
  emit?: (event: RunEvent) => void;
  signal?: AbortSignal;
  /** For deterministic tests; defaults are short real waits. */
  settleMs?: number;
  readErrorDelayMs?: number;
  maxReadErrors?: number;
}
