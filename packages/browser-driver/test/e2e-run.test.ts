import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PlanRunner, type FormPlan, type FieldBinding, type RunRecord } from '@gah/core';
import { DedicatedBrowser, DedicatedFormPage, findDedicatedBrowser } from '../src/index.js';

const exe = findDedicatedBrowser();
const run = exe ? describe : describe.skip;

type ServerState = { reloadsLeft: number; loads: number; submits: any[]; missingButtons?: boolean; dialogText?: string };
let state: ServerState;
let server: http.Server;
let base = '';

const html = () => `<!doctype html><meta charset="utf-8"><title>本地集成测试问卷</title>
<div id="app">
  <h1>本地集成测试问卷（仅测试）</h1>
  <div class="form-fill-body">
    <div class="question"><div class="question-title"><span>*</span>姓名</div><div class="question-content"><textarea id="name"></textarea></div></div>
    <div class="question"><div class="question-title"><span>*</span>手机号</div><div class="question-content"><input id="phone"></div></div>
    <div class="question"><div class="question-title"><span>*</span>参加人数</div><div class="question-content">
      <label><input type="radio" name="count" value="1">1 人</label><label><input type="radio" name="count" value="2">2 人</label>
    </div></div>
    <div class="question"><div class="question-title"><span>*</span>我已阅读并同意活动说明</div><div class="question-content"><div class="form-choice-radio">
      <div role="radio" aria-checked="false" tabindex="0" id="agree">我已阅读并同意活动说明（报名成功后请留意群通知）</div>
    </div></div></div>
    <button type="button" id="submit">提交</button>
    <div id="dialog" role="dialog" hidden>
      <p id="dialog-text"></p>
      <button type="button" id="cancel">取消</button>
      <button type="button" id="confirm">确认</button>
    </div>
    <div id="result" hidden><h2>已提交</h2></div>
  </div>
</div>
<script>
  const OPEN = ${state.reloadsLeft <= 0};
  const dialogText = ${JSON.stringify(state.dialogText ?? '确认提交你的结果吗？')};
  const fields = document.querySelectorAll('textarea, input[type=text], input[type=radio], #agree');
  if (!OPEN) {
    document.querySelectorAll('textarea, input').forEach(i => { i.disabled = true; });
    document.querySelector('#agree').setAttribute('aria-disabled','true');
    window.__locked = true;
    const banner = document.createElement('div'); banner.textContent = '收集暂未开始'; document.body.appendChild(banner);
  }
  let agreed = false;
  document.getElementById('agree').addEventListener('click', () => { agreed = true; document.getElementById('agree').setAttribute('aria-checked','true'); });
  document.getElementById('submit').addEventListener('click', () => {
    if (!OPEN) return;
    document.getElementById('dialog-text').textContent = dialogText;
    document.getElementById('dialog').hidden = false;
  });
  document.getElementById('cancel').addEventListener('click', () => { document.getElementById('dialog').hidden = true; });
  document.getElementById('confirm').addEventListener('click', async () => {
    const data = {
      name: document.getElementById('name').value,
      phone: document.getElementById('phone').value,
      count: document.querySelector('input[name=count]:checked')?.value || '',
      agree: agreed,
    };
    document.getElementById('dialog').hidden = true;
    await fetch('/api/submit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    document.getElementById('result').hidden = false;
    document.getElementById('app').hidden = true;
    document.body.insertAdjacentHTML('beforeend', '<div hidden>已提交</div>');
    document.body.innerHTML = '已提交';
    location.hash = '#/submit-result';
  });
</script>`;

run('PlanRunner with real Chromium and local HTTP form', () => {
  let browser: DedicatedBrowser;
  let profile: string;

  beforeAll(async () => {
    state = { reloadsLeft: 2, loads: 0, submits: [] };
    server = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/api/submit') {
        let body = '';
        req.on('data', c => { body += c; });
        req.on('end', () => { state.submits.push(JSON.parse(body)); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); });
        return;
      }
      if (req.url === '/form') {
        state.loads += 1;
        if (state.reloadsLeft > 0) state.reloadsLeft -= 1;
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(html());
        return;
      }
      res.writeHead(404); res.end();
    });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    const addr = server.address() as any;
    base = `http://127.0.0.1:${addr.port}`;
    profile = await mkdtemp(join(tmpdir(), 'gah-e2e-'));
    browser = await DedicatedBrowser.launch({ profileDir: profile, headless: true, executablePath: exe });
    await browser.open(base + '/form');
  }, 60000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>(r => server.close(() => r()));
    await rm(profile, { recursive: true, force: true });
  });

  it('fills from locked state after refreshes, auto-submits through a plain known dialog, and reports submitted', async () => {
    const page = new DedicatedFormPage(browser);
    const sn0 = await page.snapshot({} as never);
    expect(sn0.collection).toBe('locked');
    expect(sn0.login).toBe('logged_in');
    console.log('FIELDS0', JSON.stringify(sn0.fields.map(f => ({ k: f.key, l: f.label, kind: f.kind, en: f.enabled, opts: f.options?.map(o => [o.id, o.label]) }))));
    const before = state.loads;
    const bindings: FieldBinding[] = [
      { questionKey: 'q0', label: '姓名', kind: 'text', value: '集成测试用户' },
      { questionKey: 'q1', label: '手机号', kind: 'phone', value: '13800000001' },
      { questionKey: 'q2', label: '参加人数', kind: 'single', value: '1 人' },
      { questionKey: 'q3', label: '我已阅读并同意活动说明', kind: 'confirm', value: 'yes', confirmedOption: '我已阅读并同意活动说明（报名成功后请留意群通知）' },
    ];
    const plan: FormPlan = {
      id: 'e2e1', platform: sn0.platform, formUrl: base + '/form', formId: sn0.formId, title: sn0.title,
      fingerprint: bindings.map(b => ({ label: b.label, kind: b.kind, required: true })),
      bindings, openAt: Date.now() + 80, autoRefreshAtOpen: true,
      submission: { enabled: true, autoAgree: true, confirmSubmission: true },
    };
    const notes: string[] = [];
    const runner = new PlanRunner(plan, page, { emit: e => notes.push(e.status + ':' + e.message) });
    const record: RunRecord = await runner.run({ waitUntilOpen: true });
    console.log('E2E', record.status, 'refreshes', record.refreshes, 'loads', state.loads - before, 'submits', JSON.stringify(state.submits), notes.join(' | '));
    const snNow = await page.snapshot({} as never);
    console.log('DIALOGS_NOW', JSON.stringify(snNow.dialogs), 'canSubmit', snNow.canSubmit, 'collection', snNow.collection);
    console.log('FIELDS_NOW', JSON.stringify(snNow.fields.map(f => ({ k: f.key, l: f.label, kind: f.kind, en: f.enabled, opts: f.options?.map(o => [o.id, o.label, o.selected]), value: f.value }))));
    expect(record.status).toBe('submitted');
    expect(record.refreshes).toBe(1);
    expect(state.loads - before).toBe(1);
    expect(state.submits).toHaveLength(1);
    expect(state.submits[0]).toMatchObject({ name: '集成测试用户', phone: '13800000001', count: '1', agree: true });
  }, 60000);
});
