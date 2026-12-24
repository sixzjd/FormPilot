import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';

const root = fileURLToPath(new URL('../..', import.meta.url));
const doc = readFileSync(new URL('../../docs/ui-copy.zh-CN.md', import.meta.url), 'utf8');
const renderer = readFileSync(new URL('../../apps/desktop/src/renderer/main.tsx', import.meta.url), 'utf8');

describe('editable UI copy catalog', () => {
  it('keeps original copy IDs without duplicates, invalids or removed user-requested entries', () => {
    const ids = [...doc.matchAll(/^\[S(\d+)\]/gm)].map(m => Number(m[1]));
    expect(ids.length).toBeGreaterThan(180);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    // Removed with the personal-information library and save-information choice.
    for (const removed of [34, 49, 50, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 80, 106, 107, 108, 158, 159, 160, 161, 162, 191, 192, 198, 205, 238, 239, 246]) {
      expect(ids).not.toContain(removed);
    }
  });

  it('contains no personal-information library, answer store or remember-information copy', () => {
    for (const forbidden of ['个人信息库', '我的信息中', '信息名称', '信息库', '记住个人信息', '记住信息', '暂存本次填写', '答案格式无效']) {
      expect(doc).not.toContain(forbidden);
    }
    expect(doc).not.toContain('/*不需要这里的说明！*/');
    expect(doc).not.toContain('/*不需要*/');
    expect(doc).not.toContain('复制界面文案');
    expect(renderer).not.toContain('collectInterfaceText');
    expect(renderer).not.toContain('复制界面文案');
    expect(doc).not.toContain('DevToolsActivePort');
    expect(doc).not.toContain('远程调试');
  });

  it('lists the user-facing copy that must be editable in the app', () => {
    for (const text of ['仅用于辅助信息确认', '打开问卷', '刷新', '启动计划', '停止计划', '当前状态：', '日志', '一键复制', '自动勾选问卷中的协议', '自动提交', '要开启自动提交吗？']) {
      expect(doc.includes(text), text).toBe(true);
    }
  });

  it('does not leave Chinese renderer interface literals out of the catalog', () => {
    const source = ts.createSourceFile('main.tsx', renderer, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const omitted: string[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        const value = node.text.replace(/\s+/g, ' ').trim();
        const cjk = /[\u3400-\u9fff]/.test(value);
        const codeOnly = /^(是|否|开|关|ok|true|false)$/.test(value);
        if (cjk && !codeOnly && !doc.includes(value)) omitted.push(value);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    expect(omitted).toEqual([]);
  });
});
