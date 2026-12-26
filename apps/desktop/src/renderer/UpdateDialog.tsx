import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { UpdateState } from '../updates';

export function UpdateDialog() {
  const api = window.gah.settings;
  const ref = useRef<HTMLDialogElement>(null);
  const dismissed = useRef(false);
  const [state, setState] = useState<UpdateState>();
  const [linkError, setLinkError] = useState(false);

  useEffect(() => api?.onUpdate?.(next => {
    if (next.checking) dismissed.current = false;
    if (dismissed.current) return;
    setLinkError(false);
    setState(next);
  }), [api]);

  useLayoutEffect(() => {
    if (state && !ref.current?.open) ref.current?.showModal();
  }, [state]);

  if (!state) return null;
  const {current, checking, version, failed} = state;
  const title = checking ? '正在检查更新…' : failed ? '暂时无法检查更新' :
    version ? '发现新版本' : '已是最新版本';
  const detail = checking ? '正在获取最新版本信息。' : failed ? '无法获取 GitHub 上的版本信息，请稍后重试。' :
    version ? `当前版本 ${current}，可更新至 ${version}。` : `FormPilot 版本 ${current}`;
  function close() {
    dismissed.current = !!checking;
    ref.current?.close();
    setState(undefined);
  }
  async function openRelease() {
    try { await api.link('release'); close(); }
    catch { setLinkError(true); }
  }
  return createPortal(
    <dialog ref={ref} className="update" aria-labelledby="update-title" aria-describedby="update-detail"
      onCancel={event => { event.preventDefault(); close(); }}>
      <button className="update-close" type="button" aria-label="关闭更新提示" onClick={close}>×</button>
      <div className={'update-mark' + (failed ? ' warning' : '')}>
        <svg width="28" height="28" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {checking ? <path className="spin" d="M12 3a9 9 0 1 1-9 9"/> :
            failed ? <path d="M12 6v7m0 4v.2M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20"/> :
            version ? <path d="M12 3v12m-6-6 6 6 6-6M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/> :
            <path d="m5 12 4.5 4.5L19 7"/>}
        </svg>
      </div>
      <div aria-live="polite">
        <h2 id="update-title">{title}</h2>
        <p id="update-detail">{detail}</p>
        {linkError && <p role="alert">无法打开发布页，请稍后再试。</p>}
      </div>
      {version && state.notes && <section className="release-notes" aria-label="更新内容" tabIndex={0}>
        <strong>更新内容</strong><div>{state.notes}</div>
      </section>}
      <div className="update-buttons">
        {failed && <button onClick={openRelease}>查看发布页</button>}
        {version && <button onClick={close}>稍后再说</button>}
        {failed ? <button className="primary" onClick={() => void api.update()}>重试</button> :
         version ? <button className="primary" onClick={openRelease}>前往下载</button> :
         <button className={checking ? '' : 'primary'} onClick={close}>{checking ? '取消' : '好'}</button>}
      </div>
      <style>{css}</style>
    </dialog>, document.body);
}

const css = `
dialog.update:has(.release-notes){width:min(450px,90vw)}
.release-notes{padding:14px 16px;margin-top:16px;max-height: min(30vh,240px);overflow:auto;background:var(--soft);text-align:left;border-radius:12px;font-size:13px}
.release-notes div{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.7;color:var(--muted);margin-top:5px}
dialog.update{position:fixed;width:min(360px,90vw);padding:30px 26px 24px;color:inherit;border:0;border-radius:18px;background:white;text-align:center;box-shadow:0 20px 70px #12242033}
.update::backdrop{background:#142c2852}
body:has(.settings[open]) .update::backdrop{background:#142c283d}
.update .update-close{position:absolute;right:14px;top:14px;width:32px;min-height:32px;padding:0;background:transparent;border:0;color:var(--muted);font:24px/1 system-ui}
.update-mark{display:grid;place-items:center;width:54px;height:54px;margin:0 auto 16px;border-radius:50%;background:#daf3e9;color:var(--accent)}
.update-mark.warning{color:#a35b12;background:#fff1dc}
.update h2{font-size:20px;display:block;margin:0}
.update p{margin:6px 0 0;color:var(--muted);font-size:14px}
.update [role=alert]{color:#ab3824}
.update-buttons{display:flex;justify-content:center;gap:10px;margin-top:24px}
.update-buttons button{flex:1;min-height:39px;padding:8px 12px}
.update-buttons button:only-child{max-width:150px}
.update .spin{transform-origin:center;animation:turn 1s linear infinite}
@keyframes turn{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.update .spin{animation:none}}
`;
