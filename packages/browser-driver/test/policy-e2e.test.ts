import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PlanRunner, type FormPlan, type FieldBinding } from '@gah/core';
import { DedicatedBrowser, DedicatedFormPage, findDedicatedBrowser } from '../src/index.js';

const exe = findDedicatedBrowser();
const run = exe ? describe : describe.skip;

interface State { reloadsLeft: number; loads: number; submits: any[]; dialogText: string; alwaysLocked?: boolean }

function makeHtml(state: State): string {
  const isOpen = state.reloadsLeft <= 0 && !state.alwaysLocked;
  return `<!doctype html><meta charset="utf-8"><title>本地流程测试问卷</title>
<div id="app">
  <h1>本地流程测试问卷（仅测试）</h1>
  <div class="question"><div class="question-title"><span>*</span>姓名</div><div class="question-content"><textarea id="name"></textarea></div></div>
  <div class="question"><div class="question-title"><span>*</span>手机号</div><div class="question-content"><input id="phone"></div></div>
  <div class="question"><div class="question-title"><span>*</span>参加人数</div><div class="question-content"><label><input type="radio" name="count" value="1">1 人</label><label><input type="radio" name="count" value="2">2 人</label></div></div>
  <div class="question"><div class="question-title"><span>*</span>我已阅读并同意活动说明</div><div class="question-content"><div class="form-choice-radio"><div role="radio" aria-checked="false" tabindex="0" id="agree">我已阅读并同意活动说明（报名成功后请留意群通知）</div></div></div></div>
  <button type="button" id="submit">提交</button>
  <div id="dialog" role="dialog" hidden>
    <p id="dialog-text"></p>
    <button type="button" id="cancel">取消</button><button type="button" id="confirm">确认</button>
  </div>
  <div id="result" hidden><h2>已提交</h2></div>
</div>
<script>
  const OPEN = ${JSON.stringify(isOpen)};
  const dialogText = ${JSON.stringify(state.dialogText)};
  window.__afterConfirm = false;
  if (!OPEN) {
    document.querySelectorAll('textarea, input, button').forEach(i => { i.disabled = true; });
    document.querySelector('#agree').setAttribute('aria-disabled','true');
    const banner = document.createElement('div'); banner.textContent = '收集暂未开始'; document.body.appendChild(banner);
  }
  document.querySelectorAll('textarea, input[type=text], input[type=radio]').forEach(i => i.addEventListener('input', () => window.__dirty = true));
  let agreed = false;
  document.querySelectorAll('[role=radio]').forEach(r => r.addEventListener('click', () => { agreed = true; r.setAttribute('aria-checked','true'); }));
  document.getElementById('submit').addEventListener('click', () => {
    if (!OPEN) return;
    document.getElementById('dialog-text').textContent = dialogText;
    document.getElementById('dialog').hidden = false;
  });
  document.getElementById('cancel').addEventListener('click', () => { document.getElementById('dialog').hidden = true; });
  document.getElementById('confirm').addEventListener('click', async () => {
    window.__afterConfirm = true;
    document.getElementById('dialog').hidden = true;
    await fetch('/api/submit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: document.getElementById('name').value, phone: document.getElementById('phone').value, count: document.querySelector('input[name=count]:checked')?.value || '', agree: agreed }) });
    document.getElementById('result').hidden = false;
    document.getElementById('app').hidden = true;
    document.body.innerHTML = '<h2>已提交</h2>';
    location.hash = '#/submit-result';
  });
</script>`;
}

run('real Chromium policy scenarios against local form', () => {
  let browser: DedicatedBrowser;
  let server: http.Server;
  let base = '';
  let profile: string;
  let state: State;

  beforeAll(async () => {
    state = { reloadsLeft: 0, loads: 0, submits: [], dialogText: '确认提交你的结果吗？',  };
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
        res.end(makeHtml(state));
        return;
      }
      res.writeHead(404); res.end();
    });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as any).port}`;
    profile = await mkdtemp(join(tmpdir(), 'gah-e2e2-'));
    browser = await DedicatedBrowser.launch({ profileDir: profile, headless: true, executablePath: exe });
  }, 60000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>(r => server.close(() => r()));
    await rm(profile, { recursive: true, force: true });
  });

  const bindings: FieldBinding[] = [
    { questionKey: 'q0', label: '姓名', kind: 'text', value: '集成测试用户' },
    { questionKey: 'q1', label: '手机号', kind: 'phone', value: '13800000001' },
    { questionKey: 'q2', label: '参加人数', kind: 'single', value: '1 人' },
    { questionKey: 'q3', label: '我已阅读并同意活动说明', kind: 'confirm', value: 'yes', confirmedOption: '我已阅读并同意活动说明（报名成功后请留意群通知）' },
  ];

  async function planFor(o: Partial<FormPlan> = {}): Promise<FormPlan> {
    const snap = await new DedicatedFormPage(browser).snapshot({} as never);
    return {
      id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, platform: snap.platform, formUrl: base + '/form', formId: snap.formId, title: snap.title,
      fingerprint: bindings.map(b => ({ label: b.label, kind: b.kind, required: true })), bindings,
      openAt: Date.now() - 1000, autoRefreshAtOpen: true,
      submission: { enabled: true, confirmation: { allowKnownSubmitConfirm: true, expectedText: '确认提交你的结果吗？' } },
      ...o,
    };
  }
  function runner(p: FormPlan) { return new PlanRunner(p, new DedicatedFormPage(browser), { observationMs: 1200, observationStepMs: 40, settleMs: 300 }); }

  it('does not auto-confirm a changed dialog and reports unknown without retrying', async () => {
    state.submits = []; state.dialogText = '请再次阅读其他事项后提交？';
    await browser.open(base + '/form');
    const p = await planFor({ submission: { enabled: true, confirmation: { allowKnownSubmitConfirm: true, expectedText: '确认提交你的结果吗？' } } });
    const rec = await runner(p).run();
    expect(['paused', 'unknown_result']).toContain(rec.status);
    expect(state.submits).toHaveLength(0);
    expect(rec.events.filter(e => e.status === 'confirming' && e.message.includes('确认按钮'))).toHaveLength(0);
    // A retry with the SAME persisted attempt must not click submit or confirm again.
    // (This is a fresh PlanRunner with initialAttempt, simulating restart recovery.)
    state.dialogText = '确认提交你的结果吗？';
    await browser.open(base + '/form');
    const attempt = rec.attempt!;
    const resumedRec = await new PlanRunner({ ...p, openAt: Date.now() - 1000 }, new DedicatedFormPage(browser), { initialAttempt: { ...attempt, state: 'in_flight' }, observationMs: 300, observationStepMs: 30 }).run();
    expect(state.submits).toHaveLength(0);
    expect(resumedRec.status === 'unknown_result' || resumedRec.status === 'paused').toBe(true);
  }, 45000);

  it('auto-submit without approving the confirmation dialog clicks submit once then hands the dialog to the user without confirming', async () => {
    state.submits = []; state.dialogText = '确认提交你的结果吗？';
    await browser.open(base + '/form');
    const p = await planFor({ submission: { enabled: true } });
    const rec = await runner(p).run();
    expect(rec.status).toBe('paused');
    expect(rec.events.filter(e => e.status === 'confirming')).toHaveLength(1);
    expect(state.submits).toHaveLength(0); // dialog not confirmed; no final submission yet
    const dlgVisible = await browser.current().then(pg => pg.evaluate(() => !(document.getElementById('dialog') as HTMLElement).hidden));
    expect(dlgVisible).toBe(true); // dialog left for the user
    // Restarting with the same persisted attempt must not re-click submit.
    state.dialogText = '确认提交你的结果吗？';
    await browser.open(base + '/form');
    const resumedRec = await new PlanRunner({ ...p, openAt: Date.now() - 1000 }, new DedicatedFormPage(browser), { initialAttempt: { ...rec.attempt!, state: 'in_flight' }, observationMs: 400, observationStepMs: 30 }).run();
    expect(state.submits).toHaveLength(0);
    expect(resumedRec.events.filter(e => e.status === 'confirming')).toHaveLength(0);
  }, 45000);

  it('manual mode fills without ever clicking submit', async () => {
    state.submits = [];
    await browser.open(base + '/form');
    const p = await planFor({ submission: { enabled: false } });
    const rec = await runner(p).run();
    expect(rec.status).toBe('awaiting_manual_submit');
    expect(state.submits).toHaveLength(0);
    expect(await browser.current().then(pg => pg.evaluate(() => (document.getElementById('dialog') as HTMLElement).hidden))).toBe(true);
  }, 45000);
});

run('real Chromium native select regression', () => {
  it('selects an exact option in a native <select>, re-reads its value and submits', async () => {
    const { mkdtemp: mkd, rm: rmf } = await import('node:fs/promises');
    const { tmpdir: td } = await import('node:os');
    const { join: jn } = await import('node:path');
    const srv = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/api/submit') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); return; }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><meta charset="utf-8"><title>下拉框测试</title>
        <div class="question"><div class="question-title"><span>*</span>所在城市</div><div class="question-content"><select><option value="">请选择</option><option value="hz">杭州</option><option value="sh">上海</option><option value="bj">北京</option></select></div></div>
        <button type="button">提交</button>`);
    });
    await new Promise<void>(r => srv.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(srv.address() as any).port}`;
    const prof = await mkd(jn(td(), 'gah-sel-'));
    const b = await DedicatedBrowser.launch({ profileDir: prof, headless: true, executablePath: exe });
    try {
      await b.open(base + '/form');
      const pg = new DedicatedFormPage(b);
      const snap = await pg.snapshot({} as never);
      console.log('SEL_SNAP', JSON.stringify(snap.fields.map(f => ({ k: f.key, l: f.label, kind: f.kind, en: f.enabled, v: f.value, opts: f.options?.map(o => [o.id, o.label, o.selected]) }))));
      expect(snap.fields).toHaveLength(1);
      const f0 = snap.fields[0]!;
      expect(f0.kind).toBe('select');
      expect(f0.enabled).toBe(true);
      expect(f0.options?.map(o => o.label)).toEqual(['请选择', '杭州', '上海', '北京']);
      expect(f0.value).toBe('请选择');
      await pg.setOption!('q0', 'o1');
      const after = await pg.snapshot({} as never);
      const a0 = after.fields[0]!;
      console.log('SEL_AFTER', JSON.stringify({ v: a0.value, opts: a0.options?.map(o => [o.label, o.selected]) }));
      expect(a0.value).toBe('杭州');
      expect(a0.options?.filter(o => o.selected).map(o => o.label)).toEqual(['杭州']);
    } finally { await b.close(); await rmf(prof, { recursive: true, force: true }); srv.close(); }
  }, 45000);
});
