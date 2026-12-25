import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Uses the locally built renderer in an isolated Electron profile; no browser
// account or third-party form is involved. The display is required for a real
// renderer window, so this is an opt-in check rather than a headless unit test.
const root = fileURLToPath(new URL('../..', import.meta.url));
const electron = join(root, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron');
const run = process.env.GAH_UI_TEXT_TEST === '1' && process.platform === 'darwin' ? describe : describe.skip;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port;
      server.close(() => resolve(port));
    });
  });
}

run('renderer copyable interface text against a real Electron window', () => {
  let child!: ChildProcess;
  let profile = '';
  let ws!: WebSocket;
  let seq = 0;
  const pending = new Map<number, (message: any) => void>();
  const send = (method: string, params: Record<string, unknown> = {}) => new Promise<any>(resolve => {
    const id = ++seq;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression: string, awaitPromise = false) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
    if (result.result?.exceptionDetails) throw new Error(JSON.stringify(result.result.exceptionDetails));
    if (result.result?.result?.subtype === 'error') throw new Error(String(result.result.result.description));
    return result.result?.result?.value;
  };
  const select = async (selector: string) => {
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`);
    await wait(120);
    const bounds = JSON.parse(await evaluate(`JSON.stringify((()=>{const e=document.querySelector(${JSON.stringify(selector)}); const r=e.getBoundingClientRect(); const walk=document.createTreeWalker(e,NodeFilter.SHOW_TEXT); let n; let rects=[]; while((n=walk.nextNode())){ if(!n.textContent.trim()) continue; const range=document.createRange(); range.selectNodeContents(n); const rs=[...range.getClientRects()].filter(q=>q.width>0&&q.height>0); if(rs.length){ rects=rs; break; } } const tr=rects.length?{left:Math.min(...rects.map(q=>q.left)),right:Math.max(...rects.map(q=>q.right)),top:Math.min(...rects.map(q=>q.top)),bottom:Math.max(...rects.map(q=>q.bottom))}:{left:r.x+4,right:r.right-4,top:r.y+4,bottom:r.bottom-4}; return {x:r.x,y:r.y,w:r.width,h:r.height,selectable:getComputedStyle(e).userSelect,button:e.matches('button'), tx:tr.left, ty:(tr.top+tr.bottom)/2, tw:tr.right-tr.left}})())`));
    await evaluate('window.getSelection().removeAllRanges()');
    // Drag across rendered glyphs, not blank padding or a wide label's empty
    // right half. The text-node rectangle is computed in the current window.
    const x = bounds.tx + 1, y = bounds.ty;
    const x2 = Math.max(x + 4, bounds.tx + Math.min(bounds.tw, 100) - 2), y2 = y;
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await wait(80);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x2, y: y2, button: 'left', buttons: 1 });
    await wait(120);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', clickCount: 1 });
    return { selected: String(await evaluate('window.getSelection().toString()')), ...bounds };
  };

  beforeAll(async () => {
    const port = await freePort();
    profile = await mkdtemp(join(tmpdir(), 'gah-ui-text-'));
    const env: NodeJS.ProcessEnv = { ...process.env, GAH_USER_DATA_DIR: profile, GAH_LOCAL_TEST: '1' };
    delete env.ELECTRON_RUN_AS_NODE;
    child = spawn(electron, [root, `--remote-debugging-port=${port}`], { cwd: root, env, stdio: 'ignore' });
    let page: any;
    for (let i = 0; i < 100 && !page; i++) {
      try {
        const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as any[];
        page = pages.find(p => p.type === 'page' && p.url.includes('/renderer/index.html'));
      } catch {}
      if (!page) await wait(200);
    }
    if (!page) throw new Error('renderer window did not start');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    ws.onmessage = event => { const message = JSON.parse(String(event.data)); pending.get(message.id)?.(message); pending.delete(message.id); };
    await send('Runtime.enable');
    for (let i = 0; i < 50; i++) {
      if (await evaluate(`!!document.querySelector('.statusline')`)) break;
      await wait(150);
    }
  }, 30000);

  afterAll(async () => {
    ws?.close();
    try { child?.kill('SIGTERM'); } catch {}
    await wait(700);
    if (profile) await rm(profile, { recursive: true, force: true });
  });

  it('lets a mouse drag select headings, buttons and status text', async () => {
    for (const selector of ['h1', 'h2', '.statusline', 'button.primary', 'label.check']) {
      const hit = await select(selector);
      expect(hit.selectable, selector).toBe('text');
      expect(hit.selected.trim().length, selector).toBeGreaterThan(0);
    }
  });

  it('has no personal-information library or remember-information control in a real window', async () => {
    const state = await evaluate(`(()=>{const text=document.body.innerText; return { text, inputs:[...document.querySelectorAll('input,select,textarea')].map(i=>i.getAttribute('placeholder')||i.getAttribute('aria-label')||''), pii:!!document.querySelector('.answerlib, .answerrow, [data-answer-library]'), remember:[...document.querySelectorAll('label')].some(l=>l.textContent.includes('记住个人信息'))}})()`);
    expect(state.pii).toBe(false);
    expect(state.remember).toBe(false);
    expect(state.text.includes('个人信息库')).toBe(false);
    expect(state.text.includes('记住个人信息')).toBe(false);
    expect(state.inputs.some((x: string) => x.includes('个人信息'))).toBe(false);
    // The only inputs before a form is open are the questionnaire link and
    // the scheduling fields; no "personal details" form is pre-rendered.
    expect(state.text).toContain('填写答案');
    expect(state.text).toContain('仅用于辅助信息确认');
    expect(state.text.includes('Edge')).toBe(false);
    expect(state.text.includes('远程调试')).toBe(false);
  });

  it('has no copy action in the header', async () => {
    expect(await evaluate("Array.from(document.querySelectorAll('header button')).map(x=>x.getAttribute('aria-label'))")).toEqual(['设置']);
    await evaluate("document.querySelector('header .gear').click()");
    for (let i=0; i<40; i++) {
      if (await evaluate("!!document.querySelector('dialog.settings[open] [role=combobox]')")) break;
      await wait(75);
    }
    expect(await evaluate("document.querySelector('dialog.settings').innerText")).toContain('独立浏览器 Cookie 和缓存');
    await evaluate("document.querySelector('dialog.settings').close()");
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ',', code: 'Comma', modifiers: 4 });
    await wait(150);
    expect(await evaluate("document.querySelector('dialog.settings').open")).toBe(true);
    await evaluate("document.querySelector('dialog.settings').close()");
  });
});
