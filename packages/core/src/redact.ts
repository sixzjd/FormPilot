const PHONE_RE = /(?<!\d)1[3-9]\d{9}(?!\d)/g;
const LONG_DIGITS_RE = /(?<!\d)\d{6,}(?!\d)/g;
const SECRET_KEY_RE = /password|passwd|pwd|passcode|secret|token|otp|captcha|验证码|密码/i;

/** Return a safe log copy. Never logs submission answer values or secrets. */
export function redactForLog(input: unknown): unknown {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    return input.replace(PHONE_RE, '[手机号]').replace(LONG_DIGITS_RE, '[数字串]');
  }
  if (typeof input === 'number' || typeof input === 'boolean') return input;
  if (input instanceof Error) return { error: input.name, message: redactForLog(input.message) };
  if (Array.isArray(input)) return input.map(redactForLog);
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SECRET_KEY_RE.test(k)) { out[k] = '[已脱敏]'; continue; }
      out[k] = redactForLog(v);
    }
    return out;
  }
  return '[不支持的值]';
}
