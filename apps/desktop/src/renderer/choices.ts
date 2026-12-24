interface Question {
  kind: string;
  label: string;
  visible: boolean;
  options?: { id: string; label: string }[];
}

// Only opt in to a single explicit agreement. Eligibility declarations,
// unrelated checkboxes and opposing choices still need a manual answer.
export function agreementId(field: Question): string | undefined {
  if (!field.visible || !['confirm', 'single', 'multiple'].includes(field.kind) || field.options?.length !== 1) return;
  const option = field.options[0]!;
  const text = field.label + ' ' + option.label;
  if (!option.label.trim() || /不同意|不接受|拒绝|反对|是否|未阅读|撤回|订阅|营销|真实性|符合条件|自愿报名/.test(text)) return;
  if (!/协议|条款|隐私政策|须知|声明|活动说明/.test(text)) return;
  if (!/阅读并同意|已阅读并接受|我同意|我已同意/.test(option.label) &&
      !(/^(同意|接受|确认|是)$/.test(option.label) && /阅读并同意|同意|接受/.test(field.label))) return;
  return option.id;
}

export function suggestedTime(collection: string, hints: { at: number; raw: string }[] = [], now = Date.now()) {
  if (collection === 'open') return { at: now, raw: '' };
  if (collection !== 'locked' || hints.length !== 1) return;
  return hints[0];
}

export function localDateTime(at: number) {
  const d = new Date(at);
  return new Date(at - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}
