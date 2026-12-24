import { describe, expect, it } from 'vitest';
import { submissionPolicyError } from '../src/planValidation.js';

describe('submissionPolicyError', () => {
  it('allows manual submission with no policy', () => {
    expect(submissionPolicyError(undefined)).toBeNull();
    expect(submissionPolicyError({ enabled: false })).toBeNull();
  });
  it('allows auto-submit WITHOUT approving the confirmation dialog (dialog is left to the user)', () => {
    expect(submissionPolicyError({ enabled: true })).toBeNull();
    expect(submissionPolicyError({ enabled: true, confirmation: { allowKnownSubmitConfirm: false, expectedText: '' } })).toBeNull();
  });
  it('requires the exact pre-approved text when authorising the dialog', () => {
    expect(submissionPolicyError({ enabled: true, confirmation: { allowKnownSubmitConfirm: true, expectedText: '' } })).toContain('弹窗原文');
    expect(submissionPolicyError({ enabled: true, confirmation: { allowKnownSubmitConfirm: true, expectedText: '确认' } })).toContain('弹窗原文');
    expect(submissionPolicyError({ enabled: true, confirmation: { allowKnownSubmitConfirm: true, expectedText: '确认提交你的结果吗？' } })).toBeNull();
  });
});
