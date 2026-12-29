/**
 * Real-desktop renderer smoke test (no third-party questionnaire is touched).
 *
 * - Starts a local HTTP test form that is initially showing "收集暂未开始" and
 *   becomes open on reload.
 * - Launches the built Electron app with test-only gates:
 *     GAH_LOCAL_TEST=1 (accepts loopback http test fixture)
 *     GAH_USER_DATA_DIR=<temp> (keeps real app data untouched)
 * - Drives the actual renderer DOM via Electron's DevTools HTTP endpoint.
 * - Verifies: recognition, generic answer binding, auto-refresh once at open
 *   time, fill, auto-submit, opt-in agreement, and a single server
 *   submission without any extra personal-information option.
 *
 * Usage: node scripts/ui-smoke.mjs [path-to-electron-executable] [app-dir]
 */
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = dirname(dirname(fileURLToPath(import.meta.url)));
const electronBin = process.argv[2] || join(repo, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron');
// For a packaged Electron EXE pass '-' as appDir; for dev source pass an app dir (default: repo).
const appArg = process.argv[3] === undefined ? repo : process.argv[3];
const launchArgs = (appArg && appArg !== '-') ? [appArg] : [];
const submissions = [];
let loads = 0;
const now = new Date();
const currentMinute = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes(), 0, 0);
const pad = n => String(n).padStart(2, '0');
const fixtureTime = `${currentMinute.getFullYear()}-${pad(currentMinute.getMonth() + 1)}-${pad(currentMinute.getDate())} ${pad(currentMinute.getHours())}:${pad(currentMinute.getMinutes())} 开始`;
const scheduleStr = `${currentMinute.getFullYear()}-${pad(currentMinute.getMonth() + 1)}-${pad(currentMinute.getDate())}T${pad(currentMinute.getHours())}:${pad(currentMinute.getMinutes())}`;

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/api/submit') {
    let b = '';
    req.on('data', c => { b += c; });
    req.on('end', () => { submissions.push(JSON.parse(b)); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); });
    return;
  }
  if (req.url?.startsWith('/form')) {
    loads += 1;
    // First load is locked; the first reload at/after open time shows the form.
    const open = loads >= 2;
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>桌面端本地测试问卷</title><body>
<h1>桌面端本地测试问卷</h1><p>${fixtureTime}</p>${open ? '' : '<p>收集暂未开始</p>'}
<div class="question"><div class="question-title"><span>*</span>你的昵称</div><div class="question-content"><textarea ${open ? '' : 'disabled'} id="name"></textarea></div></div>
<div class="question"><div class="question-title"><span>*</span>联系电话</div><div class="question-content"><input ${open ? '' : 'disabled'} id="phone"></div></div>
<div class="question"><div class="question-title"><span>*</span>参加人数</div><div class="question-content"><label><input ${open ? '' : 'disabled'} type="radio" name="count" value="1">1 人</label><label><input ${open ? '' : 'disabled'} type="radio" name="count" value="2">2 人</label></div></div>
<div class="question"><div class="question-title"><span>*</span>我已阅读并同意活动说明</div><div class="question-content"><div class="form-choice-radio"><div role="radio" aria-checked="false" tabindex="0" id="agree">我已阅读并同意活动说明（报名成功后请留意群通知）</div></div></div></div>
<div class="question"><div class="question-title">虚构标签</div>${['甲','乙','丙'].map(v => `<label><input type="checkbox" name="tags" value="${v}" ${open ? '' : 'disabled'}>${v}</label>`).join('')}</div>
<button type="button" id="submit" ${open ? '' : 'disabled'}>提交</button>
<div id="result" hidden><h2>已提交</h2></div>
<script>
document.querySelectorAll('[role=radio]').forEach(r => r.addEventListener('click', () => r.setAttribute('aria-checked', 'true')));
document.getElementById('submit').addEventListener('click', async () => {
  if (!${JSON.stringify(open)}) return;
  const data = { tags: [...document.querySelectorAll('input[name=tags]:checked')].map(i => i.value).join(','), name: document.getElementById('name').value, phone: document.getElementById('phone').value, count: document.querySelector('input[name=count]:checked')?.value || '', agree: document.querySelector('[role=radio]').getAttribute('aria-checked') === 'true' };
  await fetch('/api/submit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  document.querySelectorAll('textarea, input, button').forEach(i => { i.disabled = true; });
  document.getElementById('result').hidden = false; location.hash = '#/submit-result';
  document.body.insertAdjacentHTML('beforeend', '<div hidden>已提交</div>');
});
</script></body></html>`);
    return;
  }
  res.writeHead(404); res.end();
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;
async function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => resolve(p)); });
  });
}
const port = await freePort();
const userDir = await mkdtemp(join(tmpdir(), 'gah-ui-smoke-'));
const env = { ...process.env, GAH_LOCAL_TEST: '1', GAH_USER_DATA_DIR: userDir };
delete env.ELECTRON_RUN_AS_NODE; // Electron treats this as "run as plain Node" and cannot create windows.
const proc = spawn(electronBin, [...launchArgs, `--remote-debugging-port=${port}`], { env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
let errs = '';
proc.stderr.on('data', d => { errs += d; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
let seq = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const ev = async expr => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
};
const waitFor = async (pred, label, timeout = 30000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = await ev(pred);
    if (v) return v;
    await sleep(200);
  }
  throw new Error('timeout: ' + label + ' | body=' + String(await ev('document.body.innerText')).replace(/\s+/g, ' ').slice(-400));
};
// React-controlled inputs: use the native prototype setter, then fire input/change.
const setInput = async (handleExpr, value) => {
  await ev(`(()=>{const el=${handleExpr}; const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype; const set=Object.getOwnPropertyDescriptor(proto,'value').set; set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true})); return el.value})()`);
  await sleep(250);
};

let ok = false;
try {
  let pageInfo;
  for (let i = 0; i < 150 && !pageInfo; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      pageInfo = list.find(t => t.type === 'page' && /renderer\/index\.html/.test(t.url));
    } catch { /* app still starting */ }
    if (!pageInfo) await sleep(300);
  }
  if (!pageInfo) throw new Error('no renderer page; stderr=' + errs.slice(-500));
  ws = new WebSocket(pageInfo.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id).resolve(m); pending.delete(m.id); }
  };
  await send('Runtime.enable');
  await waitFor(`!!document.querySelector('input[placeholder*="https://"]')`, 'renderer loaded');
  await ev(`document.querySelector('.gear').click()`);
  await waitFor(`document.querySelectorAll('.settings [role=combobox]:enabled').length===2`, 'settings loaded');
  for (const [index, theme] of [[2, 'dark'], [1, 'light']]) {
    await ev(`document.querySelector('.settings [role=combobox]').click()`);
    await waitFor(`!!document.querySelector('.settings [role=listbox]:popover-open')`, 'theme options');
    await ev(`document.querySelectorAll('.settings [role=listbox]:popover-open [role=option]')[${index}].click()`);
    await waitFor(`matchMedia('(prefers-color-scheme: ${theme})').matches && !!document.querySelector('.settings [role=combobox]:enabled')`, theme);
    const rows = await ev(`Array.from(document.querySelectorAll('.settings .set-row'), el => el.offsetHeight)`);
    console.log('SETTINGS_ROWS', theme, rows);
    if (rows.length !== 8 || !rows.every(height => height === 45)) throw new Error('inconsistent settings rows');
  }
  await ev(`document.querySelector('.settings-title button').click()`);
  await waitFor(`!document.querySelector('.settings[open]')`, 'settings closed');
  if (process.env.GAH_PREVIEW) {
    const shot = await send('Page.captureScreenshot', {format:'png', captureBeyondViewport:true});
    await (await import('node:fs/promises')).writeFile(process.env.GAH_PREVIEW, Buffer.from(shot.result.data,'base64'));
  }
  console.log('RENDERER_TITLE', await ev('document.title'));

  await setInput(`document.querySelector('input[placeholder*="https://"]')`, base + '/form');
  await ev(`([...document.querySelectorAll('button')].find(b=>b.textContent.includes('打开问卷'))).click()`);
  await waitFor(`document.body.innerText.includes('页面识别到开放时间')`, 'snapshot + detected open time');
  console.log('DETECTED_TIME', await ev(`(document.body.innerText.match(/已识别：[^\\n]+/)||[''])[0]`));

  await setInput(`document.querySelector('table tbody tr input[placeholder="填写答案"]')`, '集成测试用户');
  await setInput(`document.querySelectorAll('table tbody tr input[placeholder="填写答案"]')[1]`, '13800000001');
  const direct = await ev(`[...document.querySelectorAll('table tbody tr input[placeholder="填写答案"]')].map(i=>i.value)`);
  if (!Array.isArray(direct) || direct.length !== 2 || direct[0] !== '集成测试用户' || direct[1] !== '13800000001') throw new Error('per-question inputs not saved in transient UI state');
  if (await ev(`!!document.querySelector('.answerlib, .answerrow, input[placeholder*="个人信息"], input[placeholder*="新增一项信息名称"]')`)) throw new Error('personal-information module is still rendered');
  console.log('DIRECT_INPUTS', JSON.stringify(direct));

  await ev(`document.querySelectorAll('table tbody tr')[2].querySelector('[role=combobox]').click()`);
  await waitFor(`!!document.querySelector('[role=listbox]:popover-open')`, 'answer choices');
  await ev(`[...document.querySelectorAll('[role=listbox]:popover-open [role=option]')].find(o=>o.textContent==='1 人').click()`);
  await waitFor(`document.querySelectorAll('table tbody tr')[2].querySelector('[role=combobox]').textContent==='1 人'`, 'preselect on a locked form', 3000);
  for (const i of [0, 2]) {
    await ev(`document.querySelectorAll('table tbody tr .opt input')[${i}].click()`);
    await sleep(100);
  }
  console.log('BOUND', await ev(`[...document.querySelectorAll('table tbody tr')].map(r=>{return r.querySelector('[role=combobox]')?.textContent || ''}).join(' | ')`));

  if (!await ev(`document.querySelector('#auto-submit').disabled`)) throw new Error('missing agreement gate');
  await ev(`document.querySelector('#auto-agree').click()`);
  await ev(`document.querySelector('#auto-submit').click()`);
  await waitFor(`!!document.querySelector('dialog[open]')`, 'permission prompt');
  await ev(`document.querySelector('dialog button').click()`);
  if (await ev(`document.querySelector('#auto-submit').checked`)) throw new Error('cancel granted permission');
  await ev(`document.querySelector('#auto-submit').click()`);
  await ev(`document.querySelector('.authorize').click()`);
  await waitFor(`document.querySelector('#auto-submit').checked`, 'confirmation');
  if (!await ev(`document.querySelector('input[type="datetime-local"]').value.startsWith('${scheduleStr}')`)) throw new Error('missing detected time');
  if (!await ev(`document.querySelectorAll('tbody tr')[3].querySelector('.meta')?.textContent.includes('我已阅读并同意')`)) throw new Error('agreement not selected');
  if (!await ev(`document.querySelector('.schedule .primary').disabled && !document.querySelector('.risk input').checked`)) throw new Error('risk acknowledgement must be opt-in');
  if (!await ev(`window.gah.plan.start({riskAccepted:false}).then(()=>false,e=>e.message.includes('请先勾选风险提示'))`)) throw new Error('main accepted missing acknowledgement');
  await ev(`document.querySelector('.risk input').click()`);
  await waitFor(`!document.querySelector('.schedule .primary').disabled`, 'acknowledgement');
  await ev(`([...document.querySelectorAll('button')].find(b=>b.textContent.includes('启动计划'))).click()`);
  await waitFor(`(()=>{const t=(document.body.innerText.split('当前状态：')[1]||''); return t.startsWith('已填好')||t.startsWith('提交成功')||t.startsWith('提交失败')||t.startsWith('提交超时')||t.startsWith('已暂停')||t.startsWith('结果未知');})()`, 'terminal status', 45000);
  await sleep(300);
  const body = await ev('document.body.innerText');
  console.log('STATUS_LINE', (body.match(/当前状态：[^\n]+/) || [''])[0]);
  console.log('LOADS', loads, 'SUBMISSIONS', JSON.stringify(submissions));
  const s = submissions[0];
  if (submissions.length === 1 && s.name === '集成测试用户' && s.phone === '13800000001' && s.count === '1' && s.tags === '甲,丙' && s.agree === true && /当前状态：提交成功/.test(body)) {
    await waitFor(`!!document.querySelector('.link form .primary:enabled')`, 'plan finished');
    await ev(`document.querySelector('.link form .primary').click()`);
    await waitFor(`document.body.innerText.split('已打开：').length >= 3`, 'second open');
    if (await ev(`[...document.querySelectorAll('label.check')].find(l=>l.textContent.includes('自动提交')).querySelector('input').checked`)) {
      throw new Error('new form inherited submission permission');
    }
    if (await ev(`document.querySelector('.risk input').checked`)) throw new Error('new form inherited acknowledgement');
    ok = true;
  }
} catch (e) {
  console.log('SMOKE_ERROR', String(e.message).slice(0, 800));
  console.log('STDERR_TAIL', errs.slice(-300).replace(/\n/g, ' | '));
} finally {
  if (ws?.readyState === WebSocket.OPEN && process.platform === 'win32') {
    await ev('setTimeout(() => window.close(), 50)').catch(() => {});
    for (let i = 0; i < 50 && proc.exitCode === null; i++) await sleep(100);
  }
  try { ws?.close(); } catch { /* ignore */ }
  // Wait for Electron to really exit and also stop helper processes, otherwise
  // the next run could connect to a stale instance holding the debug port.
  await new Promise(resolve => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    if (proc.exitCode !== null || proc.signalCode) return finish();
    proc.once('exit', finish);
    try { process.platform === 'win32' ? proc.kill('SIGTERM') : process.kill(-proc.pid, 'SIGTERM'); } catch { try { proc.kill('SIGTERM'); } catch { /* ignore */ } }
    setTimeout(() => {
      try { process.platform === 'win32' ? proc.kill('SIGKILL') : process.kill(-proc.pid, 'SIGKILL'); } catch { try { proc.kill('SIGKILL'); } catch { /* ignore */ } }
      setTimeout(finish, 300);
    }, 2500);
    setTimeout(finish, 5000);
  });
  server.close();
  await rm(userDir, { recursive: true, force: true }).catch(() => undefined);
}
console.log(ok ? 'UI_SMOKE_PASS' : 'UI_SMOKE_FAIL');
process.exit(ok ? 0 : 1);
