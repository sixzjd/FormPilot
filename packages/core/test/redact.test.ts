import { describe, expect, it } from 'vitest';
import { redactForLog } from '../src/redact.js';

describe('redactForLog', () => {
  it('removes phones, long digits and secret-like keys', () => {
    const out = redactForLog({ msg: '已填 13800000000 学号25373236', password: 'abc', nested: { token: 'x', ok: 'fine' } }) as any;
    expect(JSON.stringify(out)).not.toContain('13800000000');
    expect(JSON.stringify(out)).not.toContain('25373236');
    expect(out.password).toBe('[已脱敏]');
    expect(out.nested.token).toBe('[已脱敏]');
    expect(out.nested.ok).toBe('fine');
  });
});
