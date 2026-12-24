import { describe, expect, it } from 'vitest';
import { runInPage } from '../../adapters/src/pageEngine.js';
import { chromium } from 'playwright-core';
import { findDedicatedBrowser } from '../../browser-driver/src/index.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const exe = findDedicatedBrowser();
const run = exe ? describe : describe.skip;

run('page engine against real platform markup snapshots', () => {
  let browser: any, page: any, dir: string;
  it('recognizes WPS titles with notes and spaces in submit label', async () => {
    browser = await chromium.launch({ executablePath: exe, headless: true });
    page = await browser.newPage();
    await page.setContent(`
      <div class="wps"><button>邀请填写</button><button>立即登录</button><button class="ksapc-btn"><span>提 交</span></button></div>
      <div class="ksapc-questions-write-container"><div class="ksapc-question-title ksapc-question-title-required"><div><span class="ksapc-question-title-index">3.</span><pre class="ksapc-question-title-title">所在年级</pre><pre class="ksapc-question-title-note">如：2023级</pre></div></div><div class="ksapc-q-input-write"><textarea class="ant-input"></textarea></div></div>
      <div class="ksapc-questions-write-container"><div class="ksapc-question-title"><div><span class="ksapc-question-title-index">5.</span><pre class="ksapc-question-title-title">有无意向交流的“领航人”</pre></div></div><div class="ksapc-q-input-write"><textarea class="ant-input"></textarea></div></div>
    `);
    const fn = runInPage.toString();
    let s: any = await page.evaluate(({ fn }: { fn: string }) => (0, eval)('(' + fn + ')')('inspect'), { fn });
    expect(s.platform).toBe('unknown');
    expect(s.fields.map((f: any) => f.label)).toEqual(['所在年级', '有无意向交流的“领航人”']);
    expect(s.fields[0].required).toBe(true);
    expect(s.collection).toBe('open');
    // WPS actual page has a login banner; verify the space-collapsed submit text is clickable only after open, not here.
    expect(s.canSubmit).toBe(true);
    await browser.close();
  });
  it('treats a WPS login banner as login_required even when fields look editable', async () => {
    browser = await chromium.launch({ executablePath: exe, headless: true });
    page = await browser.newPage();
    await page.setContent(`
      <div>WPS表单 邀请填写 登录后再填写，方便查看历史填写记录 <button>立即登录</button></div>
      <div class="ksapc-questions-write-container"><div class="ksapc-question-title"><pre class="ksapc-question-title-title">姓名</pre></div><div class="ksapc-q-input-write"><textarea class="ant-input"></textarea></div></div>
      <button class="ksapc-btn"><span>提 交</span></button>
    `);
    const fn = runInPage.toString();
    const s: any = await page.evaluate(({ fn }: { fn: string }) => (0, eval)('(' + fn + ')')('inspect'), { fn });
    expect(s.login).toBe('login_required');
    expect(s.collection).toBe('unknown');
    expect(s.fields[0].enabled).toBe(true); // still shown; runner refuses to fill unless logged_in
    await browser.close();
  });
  it('normalizes Tencent Survey question titles with no spaces and recognizes labels', async () => {
    browser = await chromium.launch({ executablePath: exe, headless: true });
    page = await browser.newPage();
    await page.setContent(`
      <section class="question question-type-select"><h2 class="question-title">01 * 必填 您所在区域</h2><span class="question-required">* 必填</span><div class="t-select"><input class="t-input__inner" placeholder="请选择"></div></section>
      <section class="question"><h2 class="question-title">02*必填您的职业？</h2><input id="q-2-a-o-0" type="radio" class="checkbox-input"><label for="q-2-a-o-0">学生</label></section>
      <button class="btn btn-submit">提交</button>
    `);
    const fn = runInPage.toString();
    const s: any = await page.evaluate(({ fn }: { fn: string }) => (0, eval)('(' + fn + ')')('inspect'), { fn });
    expect(s.fields.map((f: any) => f.label)).toEqual(['您所在区域', '您的职业？']);
    expect(s.fields[0].kind).toBe('select');
    expect(s.fields[0].enabled).toBe(false); // custom dropdown not claimed as filled
    expect(s.fields[1].kind).toBe('single');
    expect(s.fields[1].required).toBe(true);
    await browser.close();
  });

  it('marks custom t-select/ant-select as unavailable select so runner pauses instead of faking success', async () => {
    browser = await chromium.launch({ executablePath: exe, headless: true });
    page = await browser.newPage();
    await page.setContent(`
      <div class="question"><div class="question-title"><span>*</span>所在城市</div><div class="question-content"><div class="t-select t-select-input"><div class="t-input"><input class="t-input__inner" readonly placeholder="请选择"></div></div></div></div>
    `);
    const fn = runInPage.toString();
    const s: any = await page.evaluate(({ fn }: { fn: string }) => (0, eval)('(' + fn + ')')('inspect'), { fn });
    expect(s.fields).toHaveLength(1);
    expect(s.fields[0].kind).toBe('select');
    expect(s.fields[0].enabled).toBe(false);
    await browser.close();
  });

  it('ignores the WPS "continue previous fill" recovery hint while keeping the submit confirmation', async () => {
    browser = await chromium.launch({ executablePath: exe, headless: true });
    page = await browser.newPage();
    await page.setContent(`
      <div class="question"><div class="question-title">昵称</div><textarea></textarea></div>
      <button>提 交</button>
      <div class="dui-modal" role="dialog"><p>温馨提示</p><p>提交后不可修改，确定提交？</p><button>取消</button><button>确认</button></div>
      <div class="dui-modal" role="dialog"><p>提示</p><p>您之前填写过此表单，是否接着上次继续填写？上次填写时间：2026年12月22日 00:15:32</p><button>取消</button><button>确认</button></div>
    `);
    const fn = runInPage.toString();
    const s: any = await page.evaluate(({ fn }: { fn: string }) => (0, eval)('(' + fn + ')')('inspect'), { fn });
    expect(s.dialogs).toHaveLength(1);
    expect(s.dialogs[0].kind).toBe('submit_confirm');
    expect(s.unknownDialog).toBe(false);
    await browser.close();
  });

  it('does not read, toggle or approve extra dialog choices such as remember-information', async () => {
    browser = await chromium.launch({ executablePath: exe, headless: true });
    try {
      page = await browser.newPage();
      await page.setContent(`
        <div class="question"><div class="question-title">昵称</div><textarea></textarea></div>
        <button>提 交</button>
        <div class="dui-modal" role="dialog" id="dlg"><p>确认提交你的结果吗？</p>
          <label><input type="checkbox" id="private-consent">保存资料</label>
          <button id="yes" onclick="window.__yes=true">确认</button></div>
      `);
      const fn = runInPage.toString();
      const s: any = await page.evaluate(({ fn }: { fn: string }) => (0, eval)('(' + fn + ')')('inspect'), { fn });
      expect(s.dialogs[0]).toMatchObject({ kind: 'submit_confirm', text: '确认提交你的结果吗？', extraChoice: true });
      // The engine has no action to switch extra choices. The runner-level test
      // asserts that it never calls the confirm-button action in this case.
      expect(await page.evaluate(({ fn }: { fn: string }) => { const run = (0, eval)('(' + fn + ')'); for (const a of ['setRemember', 'setChoice']) { try { run(a, { checked: true, label: '确认' }); } catch {} } return { checked: (document.getElementById('private-consent') as HTMLInputElement).checked, yes: !!(window as any).__yes }; }, { fn })).toEqual({ checked: false, yes: false });
    } finally { await browser.close(); }
  });

  it('clicks the submit confirmation button, not the WPS resume hint that appears first in DOM', async () => {
    browser = await chromium.launch({ executablePath: exe, headless: true });
    page = await browser.newPage();
    await page.setContent(`
      <div class="question"><div class="question-title">昵称</div><textarea></textarea></div>
      <button>提 交</button>
      <div class="dui-modal" role="dialog" id="resume"><p>您之前填写过此表单，是否接着上次继续填写？</p><button onclick="window.__clicked='resume'">确认</button></div>
      <div class="dui-modal" role="dialog" id="submit"><p>提交后不可修改，确定提交？</p><button onclick="window.__clicked='submit'">确认</button></div>
    `);
    const fn = runInPage.toString();
    await page.evaluate(({ fn }: { fn: string }) => (0, eval)('(' + fn + ')')('clickDialogButton', { label: '确认' }), { fn });
    expect(await page.evaluate(() => (window as any).__clicked)).toBe('submit');
    await browser.close();
  });
});

run('platform routing and field grouping', () => {
  it('reads and writes all four Jinshuju fields including hidden native choices', async () => {
    const browser = await chromium.launch({ executablePath: exe, headless: true });
    try {
      const page = await browser.newPage();
      const html = ['radio','text','radio','checkbox'].map((type,i) =>
        `<div class="hash_root j-field-field_${i+1}"><div class="hash_label"><p>题目${i}</p></div>
        ${type === 'text' ? '<input type="text">' : ['甲','乙'].map(v =>
          `<label><input style="opacity:0" name="field_${i}" type="${type}"><span>${v}</span></label>`).join('')}</div>`
      ).join('') + '<button>提交</button>';
      await page.route('**/*', r => r.fulfill({ contentType:'text/html; charset=utf-8', body:html }));
      await page.goto('https://tenant.jsjform.com/f/demo');
      const { DedicatedFormPage } = await import('../../browser-driver/src/index.js');
      const form = new DedicatedFormPage({ current: async () => page });
      const read = () => form.snapshot({} as never);
      const snap = await read();
      expect(snap.fields.map(f => f.kind)).toEqual(['single','text','single','multiple']);
      expect(snap).toMatchObject({platform:'jinshuju',formId:'demo',canSubmit:true});
      await form.fill([{questionKey:'q1',kind:'text',value:'自测用户A'}] as never);
      for (const key of ['q0','q2','q3']) await form.setOption(key,'o0');
      const after = await read();
      expect(after.fields[1]?.value).toBe('自测用户A');
      for (const i of [0,2,3]) expect(after.fields[i]?.options?.map(o=>o.selected)).toEqual([true,false]);
    } finally { await browser.close(); }
  });

  it('blocks Tencent statistics and ignores success markers in query strings', async () => {
    const browser = await chromium.launch({ executablePath: exe, headless: true });
    try {
      const page = await browser.newPage();
      await page.route('**/*', r => r.fulfill({contentType:'text/html; charset=utf-8', body:'<div class="field"><h3>昵称</h3><input></div><button>提交</button>'}));
      const read = () => page.evaluate(fn => (0,eval)('('+fn+')')('inspect'), runInPage.toString());
      await page.goto('https://docs.qq.com/form/page/demo#/result');
      expect(await read()).toMatchObject({collection:'unknown',canSubmit:false,fields:[]});
      await page.goto('https://docs.qq.com/form/page/demo?from=submit-success#/fill');
      expect(await read()).toMatchObject({collection:'open',canSubmit:true});
      await page.goto('https://docs.qq.com/form/page/demo#/submit-result');
      expect(await read()).toMatchObject({collection:'submitted',canSubmit:false});
    } finally { await browser.close(); }
  });

  it('recognizes the Tencent Survey ending screen as submitted without editable controls', async () => {
    const browser = await chromium.launch({ executablePath: exe, headless: true });
    try {
      const page = await browser.newPage();
      await page.setContent('<div>问卷到此结束，感谢您的参与！</div>');
      const fn = runInPage.toString();
      const s: any = await page.evaluate(({ fn }: { fn: string }) => (0, eval)('(' + fn + ')')('inspect'), { fn });
      expect(s).toMatchObject({ collection: 'submitted', canSubmit: false, fields: [] });
    } finally {
      await browser.close();
    }
  });
});
