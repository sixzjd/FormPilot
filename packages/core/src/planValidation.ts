import type { AutoSubmitPolicy } from './types.js';

/**
 * Returns a user-facing error when a plan's submission policy is impossible
 * or unsafe; otherwise null. Auto-submitting the first click and approving a
 * known confirmation dialog are INDEPENDENT choices: a user may enable submit
 * without authorising the dialog, in which case the runner stops at the dialog
 * and hands it to the user.
 */
export function submissionPolicyError(policy: AutoSubmitPolicy | undefined): string | null {
  if (!policy || policy.enabled !== true) return null;
  const c = policy.confirmation;
  if (!c) return null;
  if (c.allowKnownSubmitConfirm === true) {
    if (typeof c.expectedText !== 'string' || c.expectedText.trim().length < 4) return '请粘贴核对过的弹窗原文，至少 4 个字。';
  }
  return null;
}
