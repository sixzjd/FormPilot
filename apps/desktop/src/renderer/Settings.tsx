import { UpdateDialog } from './UpdateDialog';
import type { UpdateState } from '../updates';
import { Dropdown } from './Dropdown';
import { createPortal } from 'react-dom';
import React, { useEffect, useRef, useState } from 'react';

import { defaults, type Preferences } from '../preferenceTypes';
interface Info { preferences: Preferences; version: string; choices: string[]; selected: string }
export interface SettingsApi {
  get(): Promise<Info>;
  save(prefs: Preferences): Promise<Preferences>;
  choose(name: string): Promise<string>;
  clear(scope: 'cookies' | 'cache' | 'both'): Promise<void>;
  update(): Promise<void>;
  onUpdate(fn: (state: UpdateState) => void): () => void;
  link(target: 'repo' | 'issues' | 'release'): Promise<void>;
  onOpen(fn: () => void): () => void;
}

export function Settings({blocked, onClear}: {blocked: boolean; onClear: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [info, setInfo] = useState<Info>();
  const [pending, setPending] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [cookies, setCookies] = useState(false);
  const [cache, setCache] = useState(false);
  const [notice, setNotice] = useState('');
  const api = window.gah.settings;

  async function run(action: () => Promise<void>) {
    setPending(true);
    setNotice('');
    try { await action(); }
    catch (e) {
      const text = String(e).replace(/^.*?Error: (?=[一-龥])/, '');
      setNotice(/^[一-龥]/.test(text) ? text : '操作未完成，请稍后重试。');
    } finally { setPending(false); }
  }
  function open() {
    if (!dialog.current || document.querySelector('dialog[open]')) return;
    setCleaning(false);
    setInfo(undefined);
    dialog.current.showModal();
    void run(async () => setInfo(await api.get()));
  }
  useEffect(() => {
    const off = api?.onOpen(open);
    return () => { if (typeof off === 'function') off(); };
  }, [api]);
  function backToSettings() {
    setCleaning(false);
    setNotice('');
  }
  function clear() {
    void run(async () => {
      await api.clear(cookies && cache ? 'both' : cookies ? 'cookies' : 'cache');
      onClear();
      setCleaning(false);
      setNotice(cookies && cache ? 'Cookie 和缓存已清理' : cookies ? 'Cookie 已清理' : '缓存已清理');
    });
  }
  const prefs = info?.preferences ?? defaults;
  function save(changes: Partial<Preferences>) {
    if (!info || pending) return;
    void run(async () => {
      const preferences = await api.save({...prefs, ...changes});
      setInfo({...info, preferences});
    });
  }
  const disabled = blocked || pending;
  return <>
    <button className="gear" type="button" title="设置" aria-label="设置" aria-haspopup="dialog" onClick={open}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m9.6 3 .6-1h3.6l.6 1 .4 1.7 1.8 1 1.7-.5 1.1.2 1.9 3.3-.5 1-1.3 1.2v2.2l1.3 1.2.5 1-1.9 3.3-1.1.2-1.7-.5-1.8 1-.4 1.7-.6 1h-3.6l-.6-1-.4-1.7-1.8-1-1.7.5-1.1-.2-1.9-3.3.5-1 1.3-1.2v-2.2L3.2 9.7l-.5-1 1.9-3.3 1.1-.2 1.7.5 1.8-1Z"/><circle cx="12" cy="12" r="3.5"/>
      </svg>
    </button>
    {createPortal(<dialog ref={dialog} className="settings" aria-labelledby="settings-title" onCancel={e => { if (pending) e.preventDefault(); }}>
      <div className="settings-title"><h2 id="settings-title">{cleaning ? '清理浏览器数据' : '设置'}</h2>
        <button type="button" aria-label={cleaning ? '返回设置' : '关闭设置'} disabled={pending} onClick={cleaning ? backToSettings : () => dialog.current?.close()}>×</button>
      </div>
      {cleaning ? <>
        <p className="muted">仅清理 FormPilot 的独立浏览器，不影响日常浏览器。</p>
        <div className="set-group">
          <label className="set-row"><input type="checkbox" checked={cookies} disabled={pending} onChange={e=>setCookies(e.target.checked)}/>
            <div>Cookie<p>清理后，部分网站需要重新登录。</p></div></label>
          <label className="set-row"><input type="checkbox" checked={cache} disabled={pending} onChange={e=>setCache(e.target.checked)}/>
            <div>缓存<p>清理网页、图片和脚本缓存。</p></div></label>
        </div>
        <p className="muted">清理会关闭问卷窗口，并清空当前填写的答案。此操作无法撤销。</p>
        <div className="actions">
          <button disabled={pending} onClick={backToSettings}>取消</button>
          <button className="authorize" disabled={disabled || (!cache && !cookies)} onClick={clear}>确认清理</button>
        </div>
      </> : info && <>
        <h3>通用</h3>
        <div className="set-group">
          <div className="set-row">外观
            <Dropdown label="外观" value={prefs.theme} disabled={pending}
              options={[{id:'system',label:'跟随系统'},{id:'light',label:'浅色'},{id:'dark',label:'深色'}]}
              onChange={theme=>save({theme:theme as Preferences['theme']})}/>
          </div>
          <label className="set-row">计划结束时发送通知
            <input type="checkbox" role="switch" checked={prefs.notifications} disabled={pending}
              onChange={e=>save({notifications:e.target.checked})}/>
          </label>
          <label className="set-row" title="允许屏幕熄灭，合盖或手动休眠仍会中断计划">计划运行时防止自动休眠
            <input type="checkbox" role="switch" checked={prefs.keepAwake} disabled={disabled}
              onChange={e=>save({keepAwake:e.target.checked})}/>
          </label>
        </div>
        <h3>浏览器</h3>
        <div className="set-group">
          <div className="set-row">独立浏览器
            <Dropdown label="独立浏览器" value={info.selected} disabled={disabled}
              options={[{id:'auto',label:'自动选择'}, ...info.choices.map(name=>({id:name,label:name}))]}
              onChange={value => void run(async () => {
                const selected = await api.choose(value);
                setInfo({...info,selected});
                setNotice('下次打开问卷时生效');
              })}/>
          </div>
        </div>
        <h3>隐私</h3>
        <div className="set-group">
          <div className="set-row">独立浏览器 Cookie 和缓存
            <button disabled={disabled} onClick={()=>{
              setCookies(false); setCache(false); setCleaning(true); setNotice('');
            }}>清理</button>
          </div>
        </div>
        {blocked && <p className="muted">请等当前操作完成后再切换浏览器或清理数据。</p>}
        <h3>关于</h3>
        <div className="set-group">
          <div className="set-row">版本 {info.version}
            <button disabled={pending} onClick={()=>void run(()=>api.update())}>检查更新</button>
          </div>
          <button className="set-row" disabled={pending} onClick={()=>void run(()=>api.link('repo'))}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="var(--accent)" aria-hidden="true">
              <path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.3c-3.3.7-4-1.4-4-1.4-.6-1.4-1.4-1.8-1.4-1.8-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.9 2.8 1.4 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-6A4.7 4.7 0 0 1 5.6 8.3c-.1-.3-.6-1.6.1-3.3 0 0 1-.3 3.3 1a11.5 11.5 0 0 1 6 0c2.3-1.3 3.3-1 3.3-1 .7 1.7.2 3 .1 3.3a4.7 4.7 0 0 1 1.3 3.3c0 4.6-2.8 5.6-5.5 5.9.5.4.8 1.1.8 2.2v3.4c0 .3.2.7.8.6A12 12 0 0 0 12 .3Z"/>
            </svg>Github<i aria-hidden="true">↗</i></button>
          <button className="set-row" disabled={pending} onClick={()=>void run(()=>api.link('issues'))}>反馈问题<i aria-hidden="true">↗</i></button>
        </div>
      </>}
      <div role="status" className="settings-note">{pending ? '处理中…' : notice}</div>
    </dialog>, document.body)}
    <UpdateDialog/>
    <style>{styles}</style>
  </>;
}
const styles = `
.gear{display:grid;place-items:center}
dialog.settings{width:min(450px,90vw);max-height:90vh;box-sizing:border-box;background:white;box-shadow:0 20px 70px #12242033;border:0;border-radius:18px;padding:22px 26px;color:inherit;text-align:left}
.settings::backdrop{background:#142c2852}
.settings input[role=switch]{appearance:none;cursor:pointer;position:relative;width:38px;height:22px;border-radius:14px;background:var(--switch-off);border:0;margin-left:auto;padding:0}
.settings input[role=switch]:checked{background:var(--solid)}
.settings input[role=switch]:disabled{cursor:default;opacity:.55}
.settings input[role=switch]::after{content:'';position:absolute;top:3px;left:3px;height:16px;width:16px;border-radius:50%;background:white;box-shadow:0 1px 3px #0002}
.settings input[role=switch]:checked::after{left:19px}
.settings-title,.set-row{display:flex;align-items:center;gap:12px}
.settings-title h2{font-size:20px;margin:0}
.settings-title button{margin-left:auto;font:24px/1 system-ui;border:0;color:var(--muted);min-height:32px;width:32px;padding:0}
.settings h3{color:var(--muted);font-size:13px;font-weight:500;margin:18px 0 6px}
.set-group{border-radius:12px;background:#f5f8f7;border:1px solid var(--line);overflow:hidden;margin-top:8px}
.settings .set-row{background:transparent;width:100%;border:0;min-height:45px;border-radius:0;margin:0;padding:5px 15px;font-weight:450}
.set-row+.set-row{border-top:1px solid var(--line)}
.set-row button,.set-row i{margin-left:auto}
.set-row button{min-height:34px;padding:5px 12px;font-size:13px}
.set-row button{color:var(--accent)}
.set-row button.dropdown{padding-block:4px;width:160px;max-width:58%;color:inherit;font-size:14px}
.set-row .dropdown-list{font-size:14px}
.set-row i{font:18px system-ui;color:var(--muted)}
.set-row p{margin:2px 0 0;color:var(--muted);font-size:13px}
.settings-note{color:var(--accent);font-size:13px;margin-top:12px}
.settings-note:empty{display:none}
.settings :focus-visible{outline-offset:-3px}
.settings .authorize:disabled{background:#e6edeb;color:var(--muted)}
`;
