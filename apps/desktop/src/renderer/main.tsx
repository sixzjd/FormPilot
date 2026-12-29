import { makeDraft, restoreDraft, type DraftApi, type Draft, type DraftFile } from '../draft';
import { DraftTools, draftCss } from './DraftTools';
import { Countdown, pastedLinks } from './planDisplay';
import { appearance } from './appearance';
import { Dropdown, dropdownCss } from './Dropdown';
import { Settings, type SettingsApi } from './Settings';
import { agreementId, localDateTime, suggestedTime } from './choices';
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

interface Field { key: string; label: string; kind: string; required: boolean; value?: string; enabled: boolean; visible: boolean; options?: { id: string; label: string; selected: boolean; enabled: boolean }[] }
interface Snapshot { platform: string; formId: string; title: string; login: string; collection: string; fields: Field[]; canSubmit: boolean; dialogs?: { kind: string; text: string; buttons: string[]; extraChoice?: boolean }[]; unknownDialog?: boolean; error?: string; openTimeHints?: { raw: string; at: number; hasYear: boolean }[] }
declare global { interface Window { gah: { draft: DraftApi; platform: string; settings: SettingsApi; browser: { open(url: string): Promise<{ info: unknown; snapshot: Snapshot }>; snapshot(): Promise<Snapshot>; stop(): Promise<boolean> }; plan: { start(p: unknown): Promise<{ started: boolean; keepingAwake?: boolean }>; stop(): Promise<boolean>; onEvent(cb: (e: any) => void): () => void; onDone(cb: (r: any) => void): () => void } } } }

const PLATFORMS: Record<string, string> = { tencent_docs: '腾讯文档', tencent_survey: '腾讯问卷', wjx: '问卷星', jinshuju: '金数据', wps_forms: 'WPS 表单', unknown: '未识别（不自动填写）' };
const KINDS: Record<string, string> = { text: '单行文本', textarea: '多行文本', phone: '手机号', single: '单选', multiple: '多选', select: '下拉', confirm: '确认题' };
const STATUS: Record<string, string> = { idle: '未启动', scheduled: '等待开放', waiting: '正在检查问卷', refreshing: '正在刷新页面', filling: '正在填写', awaiting_manual_submit: '已填好，请核对后提交', confirming: '正在核对并提交', submitted: '提交成功', submit_failed: '提交失败', submit_timeout: '提交超时', paused: '已暂停', unknown_result: '结果未知，请到问卷页面核对', cancelled: '已取消' };

function App() {
  const [keepingAwake,setKeepingAwake] = useState(false);
  const [target,setTarget] = useState(0);
  const [url, setUrl] = useState('');
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const feedbackTimer = useRef<number | undefined>(undefined);
  const [log, setLog] = useState<string[]>([]);
  const [status, setStatus] = useState('idle');
  const [timeEdited, setTimeEdited] = useState(false);
  const [timeSource, setTimeSource] = useState('');
  const [bindings, setBindings] = useState<Record<string, string>>({});
  const [confirmOptions, setConfirmOptions] = useState<Record<string, string>>({});
  const [openTime, setOpenTime] = useState('');
  const [autoAgree, setAutoAgree] = useState(false);
  const permission = useRef<HTMLDialogElement>(null);
  const [autoSubmit, setAutoSubmit] = useState(false);

  const [file,setFile] = useState<DraftFile>();
  const [pendingDraft,setPendingDraft] = useState<Draft>();
  const [savedAnswers,setSavedAnswers] = useState('');
  const [draftNote,setDraftNote] = useState('');
  const [filing,setFiling] = useState(false);
  const [openedUrl, setOpenedUrl] = useState('');
  const [error, setError] = useState('');
  const [planError, setPlanError] = useState('');
  const [riskAccepted, setRiskAccepted] = useState(false);
  const [running, setRunning] = useState(false);
  const press = useRef<{ x: number; y: number } | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => {
    const offEvent = window.gah.plan.onEvent(e => { setStatus(e.status); addLog(`${STATUS[e.status] || e.status}：${e.message}`); });
    // Live events were already appended by onEvent; do not append them a second time on completion.
    const offDone = window.gah.plan.onDone(r => { setAutoSubmit(false); setAutoAgree(false); setRiskAccepted(false); setStatus(r.status); setBusy(false); setRunning(false); });
    return () => { offEvent(); offDone(); window.clearTimeout(feedbackTimer.current); };
  }, []);

  function addLog(line: string) { setLog(prev => [...prev.slice(-199), line]); }
  const logLines = [...log].reverse();
  async function copyLog() {
    if (!logLines.length) return;
    try {
      await navigator.clipboard.writeText(logLines.join('\n'));
      setCopyStatus('日志已复制');
    } catch {
      setCopyStatus('复制失败，请选中日志后手动复制。');
    }
    window.clearTimeout(feedbackTimer.current);
    feedbackTimer.current = window.setTimeout(() => setCopyStatus(''), 2500);
  }

  function errorText(e: unknown) {
    const message = (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    if (/closed|Target page/i.test(message)) return '问卷窗口已关闭，请重新打开问卷。';
    if (/timeout|net::/i.test(message)) return '网页没能加载，请检查网络和问卷链接后重试。';
    return /^[一-龥]/.test(message) ? message : '请检查问卷窗口是否正常，再试一次。';
  }
  const answerState = JSON.stringify([bindings,confirmOptions]);
  const dirty = savedAnswers ? answerState!==savedAnswers : [...Object.values(bindings),...Object.values(confirmOptions)].some(Boolean);

  function forgetDraft() {
    setFile(undefined); setPendingDraft(undefined); setDraftNote(''); setSavedAnswers('');
  }

  async function saveDraft(as:boolean) {
    if (!snap || !snap.fields.length || changedUrl || filing || busy || running) return;
    setFiling(true);
    try {
      const draft=makeDraft(openedUrl,snap,bindings,confirmOptions);
      const saved=await window.gah.draft.save(draft,as?undefined:file?.id);
      if (saved) {
        setFile(saved); setSavedAnswers(answerState);
        setDraftNote('');
      }
    } catch (e) { setDraftNote(errorText(e)); }
    finally { setFiling(false); }
  }

  async function loadDraft() {
    if (filing || busy || running) return;
    setFiling(true);
    try {
      const result=await window.gah.draft.open();
      if (!result) return;
      resetForm(); setSnap(null); setOpenedUrl(''); setError('');
      setUrl(result.draft.url); setPendingDraft(result.draft); setFile(result.file);
      setSavedAnswers('');
      setDraftNote(`已打开 ${result.file.name}，请核对链接，再点「打开问卷」恢复答案。`);
    } catch (e) { setDraftNote(errorText(e)); }
    finally { setFiling(false); }
  }

  function applyDraft(s:Snapshot) {
    if (!pendingDraft || pendingDraft.url!==url.trim()) return;
    if (s.login!=='logged_in' || !s.fields.length || s.error) {
      setDraftNote('请在问卷窗口确认题目可见，再点「刷新」恢复草稿。');
      return;
    }
    const restored=restoreDraft(pendingDraft,s);
    setPendingDraft(undefined);
    if (!restored) {
      forgetDraft();
      setDraftNote('问卷、题目或选项已变化，未带入草稿答案。');
      return;
    }
    setBindings(restored.text); setConfirmOptions(restored.selected);
    setSavedAnswers(JSON.stringify([restored.text,restored.selected]));
    setDraftNote('');
    addLog('已恢复草稿，请核对答案。');
  }
  function resetForm() {
    setRiskAccepted(false);
    setBindings({});
    setConfirmOptions({});
    setAutoSubmit(false);
    setAutoAgree(false);
    setOpenTime('');
    setTimeEdited(false);
    setTimeSource('');
    setPlanError('');
    setStatus('idle');
  }
  function structure(s: Snapshot | null) {
    if (!s) return '';
    return JSON.stringify([s.platform, s.formId, s.title, s.fields.map(f => [
      f.key, f.label, f.kind, f.required, f.options?.map(o => [o.id, o.label]),
    ])]);
  }
  function changeUrl(value: string) {
    setAutoSubmit(false); setAutoAgree(false); setRiskAccepted(false);
    if (pendingDraft && value.trim()!==pendingDraft.url) forgetDraft();
    setUrl(value); setError('');
  }
  function pasteLink(text: string) {
    const links = pastedLinks(text);
    changeUrl(links.length === 1 ? links[0]! : '');
    if (links.length > 1) setError('检测到多个问卷链接，请只粘贴一个。');
    if (!links.length) setError('未找到支持的问卷链接，请检查复制的内容。');
  }
  async function openForm() {
    if (busy || running || !url.trim()) return;
    setError('');
    if (!pendingDraft) forgetDraft();
    setBusy(true); setSnap(null); resetForm();
    try {
      const res = await window.gah.browser.open(url.trim());
      setOpenedUrl(url.trim());
      setSnap(res.snapshot);
      applyDraft(res.snapshot);
      applyDetectedTime(res.snapshot, true);
      addLog(`已打开：${res.snapshot.title || '未读到标题'}（${PLATFORMS[res.snapshot.platform] || res.snapshot.platform}）`);
      addLog(res.snapshot.openTimeHints?.length ? `页面识别到开放时间：${res.snapshot.openTimeHints.map(h => h.raw).join('；')}` : '问卷未注明开放时间');
    } catch (e) { setError(errorText(e)); addLog('打开失败：' + errorText(e)); }
    finally { setBusy(false); }
  }
  async function refreshSnapshot() {
    setError(''); setPlanError('');
    setBusy(true);
    try {
      const s = await window.gah.browser.snapshot();
      const changed = structure(snap) !== structure(s);
      if (changed) {
        if (!pendingDraft) forgetDraft();
        resetForm();
        addLog('问卷内容有变化，请重新核对答案、时间和提交设置');
      }
      setSnap(s);
      applyDraft(s);
      applyDetectedTime(s, changed);
      addLog('已刷新');
    }
    catch (e) { setError(errorText(e)); addLog('读取失败：' + errorText(e)); }
    finally { setBusy(false); }
  }
  function applyDetectedTime(s: Snapshot, fresh = false) {
    if (!fresh && timeEdited) return;
    const hint = suggestedTime(s.collection, s.openTimeHints);
    setOpenTime(hint ? localDateTime(hint.at) : '');
    setTimeSource(hint?.raw || '');
  }
  const agreements = snap?.fields.filter(f => agreementId(f)) ?? [];
  function answerFor(f: Field) {
    return (autoAgree && agreementId(f)) || confirmOptions[f.key] || '';
  }
  function buildPlan() {
    if (!riskAccepted) throw new Error('请先勾选风险提示。');
    const fields = snap?.fields || [];
    if (!snap || fields.length === 0) throw new Error('请先打开问卷，等题目加载完成。');
    if (snap.unknownDialog) throw new Error('页面有未知弹窗，请先在浏览器中处理');
    if (snap.login !== 'logged_in') throw new Error('请先在问卷窗口登录，再点“刷新”。');
    if (snap.collection !== 'open' && snap.collection !== 'locked') throw new Error(`页面当前状态不可填写：${snap.collection}`);
    // Choice/confirm questions are answered in confirmOptions, not in the
    // text-field binding select. Every question must have exactly one of the
    // two explicit user confirmations before scheduling.
    const missing = fields.filter(f => {
      const isChoice = f.kind === 'confirm' || f.kind === 'single' || f.kind === 'multiple' || f.kind === 'select';
      return isChoice ? !answerFor(f).trim() : !(bindings[f.key] || '').trim();
    });
    if (missing.length) throw new Error(`还有题目没填：${missing.map(f => f.label).join('、')}`);
    // Every answer belongs only to its own question and lives in this
    // renderer's transient state. There is no personal-information library or
    // cross-question reference, and no answer is persisted or sent to main
    // until the user starts this plan.
    const out = fields.map(f => {
      if (f.kind === 'confirm' || f.kind === 'single' || f.kind === 'multiple' || f.kind === 'select') {
        const optId = answerFor(f);
        if (!optId) throw new Error(`请逐题手动确认选项原文：${f.label}`);
        if (f.kind === 'multiple') {
          const labels = optId.split('|').map(id => {
            const choice = f.options?.find(o => o.id === id);
            if (!choice?.label) throw new Error(`选项已变化：${f.label}`);
            return choice.label;
          });
          return { questionKey: f.key, label: f.label, kind: f.kind, value: labels };
        }
        const option = f.options?.find(o => o.id === optId);
        if (!option) throw new Error(`选项已变化：${f.label}`);
        if (f.kind === 'confirm') return { questionKey: f.key, label: f.label, kind: f.kind, value: 'yes', confirmedOption: option.label };
        return { questionKey: f.key, label: f.label, kind: f.kind, value: option.label };
      }
      const val = (bindings[f.key] || '').trim();
      if (!val) throw new Error(`请填写答案：${f.label}`);
      return { questionKey: f.key, label: f.label, kind: f.kind, value: val };
    });
    const plan = {
      riskAccepted, id: `plan-${Date.now()}`, platform: snap.platform, formUrl: openedUrl, formId: snap.formId, title: snap.title,
      fingerprint: fields.map(f => ({ label: f.label, kind: f.kind, required: f.required })),
      bindings: out, openAt: new Date(openTime).getTime(), autoRefreshAtOpen: true,
      submission: { enabled: autoSubmit && autoAgree, autoAgree, confirmSubmission: autoSubmit && autoAgree },
    };
    if (!Number.isFinite(plan.openAt)) throw new Error('请设置开放时间。');
    return plan;
  }
  async function startPlan() {
    setPlanError('');
    try {
      const plan = buildPlan();
      setTarget(plan.openAt);
      setKeepingAwake(false);
      setRunning(true);
      const r = await window.gah.plan.start(plan);
      setKeepingAwake(!!r.keepingAwake);
      if (!r.started) throw new Error('计划未启动，请重试。');
      addLog(`计划已启动：${new Date(plan.openAt).toLocaleString('zh-CN', { hour12: false })}，${autoSubmit ? '自动提交' : '人工提交'}`);
    } catch (e) { setRunning(false); setPlanError(errorText(e)); addLog('无法启动：' + errorText(e)); }
  }
  async function stopPlan() { await window.gah.plan.stop(); addLog('已请求停止计划'); }

  const changedUrl = !!snap && url.trim() !== openedUrl;
  const needsLogin = snap?.login === 'login_required';
  const unavailable = snap?.collection === 'closed' || snap?.collection === 'submitted';
  const locked = filing || !!pendingDraft || busy || running || changedUrl || unavailable || !!error || !!snap?.error;
  const progress = snap?.fields.filter(f => (bindings[f.key] || answerFor(f)).trim()).length ?? 0;
  const collection = ({ locked: '尚未开放', open: '可以填写', closed: '已结束、已满或暂停收集', submitted: '已提交' } as Record<string,string>)[snap?.collection || ''] || '尚未确认';
  return (
    <div className="app" onPointerDownCapture={e => { press.current = e.button === 0 ? { x: e.clientX, y: e.clientY } : null; suppressClick.current = false; }} onPointerMoveCapture={e => { if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 4) suppressClick.current = true; }} onClickCapture={e => { if (suppressClick.current && (e.target as Element).closest('button')) { e.preventDefault(); e.stopPropagation(); } suppressClick.current = false; }}>

      <div className="titlebar" data-platform={window.gah.platform} aria-hidden="true" />
      <div className="content">
      <header>
        <h1><svg viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="11" fill="currentColor"/><path d="M11 9h14v18H11z" fill="none" stroke="white" strokeWidth="2" strokeLinejoin="round"/><path d="m14 18 3 3 5-6" fill="none" stroke="#acffdb" strokeWidth="2.4"/></svg>FormPilot</h1>
        <span className="muted">仅用于辅助信息确认</span>
        <Settings blocked={running || busy} onClear={() => {
          forgetDraft();
          if (snap) { setSnap(null); resetForm(); setOpenedUrl(''); setError(''); }
        }} />
      </header>
      <main>
        <section className="link card">
          <div className="link-heading">
            <h2><b>1</b>问卷链接</h2>
            <DraftTools blocked={filing || busy || running} dirty={dirty} canSave={!!snap?.fields.length && !changedUrl && !pendingDraft} open={loadDraft} save={saveDraft}/>
          </div>
          <form onSubmit={e => { e.preventDefault(); void openForm(); }}>
            <input autoFocus aria-label="问卷链接" value={url} disabled={busy || running} onChange={e => changeUrl(e.target.value)}
              onPaste={e => {
                const text = e.clipboardData.getData('text');
                if (pastedLinks(text).length || /\s/.test(text.trim())) {
                  e.preventDefault();
                  pasteLink(text);
                }
              }} placeholder="粘贴问卷填写链接（https://…）" />
            <button type="button" className="paste" disabled={running || busy}
              onClick={async () => {
                try { pasteLink(await navigator.clipboard.readText()); }
                catch { setError('无法读取剪贴板，请在输入框中直接粘贴。'); }
              }}>粘贴</button>
            <button className="primary" disabled={running || busy || !url.trim()}>{busy && !snap ? '正在打开…' : '打开问卷'}</button>
            {snap && <button type="button" onClick={refreshSnapshot} disabled={busy || running || changedUrl}>{busy ? '正在刷新…' : '刷新'}</button>}
          </form>
          <div aria-live="polite">
            {draftNote ? <p className="draft-note">{draftNote}</p> : file && <p className="draft-note">{dirty ? '未保存的更改' : '已保存'} · {file.name}</p>}
            {error || snap?.error ? <p className="err">{error || snap?.error}</p>
             : changedUrl ? <p>链接已更改。打开新问卷会清空当前答案。</p>
             : snap ? <p className="meta"><strong>{snap.title || '未读到标题'}</strong> · {PLATFORMS[snap.platform] || PLATFORMS.unknown} · {collection} · {needsLogin ? '请在问卷窗口登录，再点“刷新”。' : snap.login === 'logged_in' ? '已登录' : '登录状态待确认'}</p>
             : <p className="muted">已支持腾讯文档、腾讯问卷、问卷星、金数据和 WPS 表单</p>}
          </div>
        </section>
        <section className="card answers">
          <h2><b>2</b>填写答案{snap?.fields.length ? <small>已填 {progress} / {snap.fields.length}</small> : null}</h2>
          {!!snap?.fields.length && <progress className="answer-progress" aria-label="填写进度" value={progress} max={snap.fields.length}/>}
          {!snap?.fields.length && <div className="empty">
            <svg width="150" height="102" viewBox="0 0 150 102" aria-hidden="true">
              <ellipse cx="74" cy="91" rx="56" ry="5" fill="#e5efeb"/>
              <rect x="40" y="12" width="65" height="76" rx="8" fill="#c2e6da" transform="rotate(-10 72 50)"/>
              <g stroke="#286255" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" transform="rotate(6 76 51)">
                <rect x="46" y="9" width="62" height="80" rx="7" fill="#fbfffd"/>
                <path d="M57 30l3 3 6-7m-9 22 3 3 6-7" fill="none"/><rect x="57" y="62" width="8" height="8" rx="2" fill="#def6eb"/>
                <path d="M74 30h22M74 48h22M74 66h12" stroke="#8bb8ac" strokeWidth="3"/>
                <path d="M88 77l4-13 27-31q4-5 9 0t-1 8L100 73z" fill="#ffce77"/><path d="m92 64 8 9m15-35 9 8" />
              </g>
            </svg>
            <strong>{!snap ? '打开问卷后，题目会显示在这里' : unavailable ? collection : '还没读到题目'}</strong>
            <span className="muted">{!snap ? '退出助手后，未保存的答案会清空' : !unavailable && '请在问卷窗口确认能看到题目，再点“刷新”。'}</span>
          </div>}
          <fieldset disabled={locked} onChange={() => setPlanError('')}>
{snap?.fields?.length ? <table><thead><tr><th>题目</th><th>类型</th><th>你的答案</th></tr></thead><tbody>
            {snap.fields.map(f => <tr key={f.key}>
              <td>{f.required ? '* ' : ''}{f.label}</td><td>{KINDS[f.kind] || f.kind}</td><td>
                {autoAgree && agreementId(f) ? <span className="meta">{f.options?.[0]?.label}</span> : f.kind === 'confirm' || f.kind === 'single' || f.kind === 'multiple' || f.kind === 'select' ? (
                  f.kind === 'multiple'
                    ? <div>{(f.options || []).map(o => <label key={o.id} className="opt"><input type="checkbox" checked={(confirmOptions[f.key] || '').split('|').includes(o.id)} onChange={e => { const cur = (confirmOptions[f.key] || '').split('|').filter(Boolean); setConfirmOptions({ ...confirmOptions, [f.key]: e.target.checked ? [...cur, o.id].join('|') : cur.filter(x => x !== o.id).join('|') }); }} />{o.label}</label>)}</div>
                    : <Dropdown label={f.label} disabled={locked} value={confirmOptions[f.key] || ''}
                        options={[{id:'',label:'请选择'}, ...(f.options || []).map(({id,label}) => ({id,label}))]}
                        onChange={value => {setConfirmOptions({...confirmOptions, [f.key]:value}); setPlanError('');}}/>
                ) : <div>
                  <input aria-label={f.label} placeholder="填写答案" autoComplete="off" value={bindings[f.key] || ''} onChange={e => setBindings({ ...bindings, [f.key]: e.target.value })} />
                </div>}
              </td>
            </tr>)}</tbody></table> : null}

          </fieldset>
        </section>
        <aside>
          <section className="card schedule">
            <h2><b>3</b>定时填写</h2>
            {running && status === 'scheduled' && <Countdown target={target} awake={keepingAwake}/>}
            <fieldset hidden={running} disabled={locked} onChange={() => setPlanError('')}>
              <label>开放时间（本机时间）<input type="datetime-local" step="1" value={openTime} onChange={e => {setOpenTime(e.target.value); setTimeEdited(true); setTimeSource('');}} /></label>
              {timeSource ? <p className="muted">已识别：{timeSource}</p>
                : snap?.collection === 'open' && !timeEdited ? <p className="muted">问卷已开放，启动后立即填写。</p>
                : snap?.collection === 'locked' && !openTime && <p className="muted">无法确定开放时间，请手动设置。</p>}
              <label className="check"><input id="auto-agree" type="checkbox" disabled={!snap?.fields.length} checked={autoAgree} onChange={e => {
                setRiskAccepted(false);
                setAutoSubmit(false);
                setAutoAgree(e.target.checked);
              }} />自动勾选问卷中的协议</label>
              {autoAgree && <div className="muted">{agreements.map(f => <p key={f.key}>{f.label} · {f.options?.[0]?.label}</p>)}</div>}
              <label className="check"><input id="auto-submit" type="checkbox" disabled={!autoAgree} checked={autoSubmit} onChange={e => {
                if (e.target.checked) permission.current?.showModal();
                else { setAutoSubmit(false); setRiskAccepted(false); }
              }} />自动提交</label>
              <label className="check risk"><input type="checkbox" required checked={riskAccepted} onChange={e => setRiskAccepted(e.target.checked)} />我已知晓，助手不保证填写或提交成功。我会自行核对结果，并承担失败的风险。</label>
            </fieldset>
            {running ? <button className="stop" onClick={stopPlan}>停止计划</button> : <button className="primary" disabled={!riskAccepted || locked || !snap?.fields.length || needsLogin || ['submitted','submit_failed','submit_timeout','unknown_result'].includes(status)} onClick={startPlan}>启动计划</button>}
            <div className="statusline" role="status">当前状态：<strong>{STATUS[status] || status}</strong></div>
            {status === 'submit_timeout' && <p className="err">尚未收到结果，问卷可能已提交。请先核对，助手不会重试。</p>}
            {status === 'submit_failed' && <p className="err">请到问卷页面查看原因，助手不会重试。</p>}
            {planError && <p role="alert" className="err">{planError}</p>}
          </section>
        </aside>
      </main>
      <section className="card log">
        <div className="log-head">
          <h2 id="log-title">日志</h2>
          <span role="status">{copyStatus}</span>
          <button disabled={!log.length} onClick={copyLog}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1"/>
            </svg>一键复制
          </button>
        </div>
        <div role="log" aria-labelledby="log-title">
          {logLines.length ? logLines.map((line, i) => <div key={log.length-i}>{line}</div>) : <span>暂无记录</span>}
        </div>
      </section>
      <footer>仅填写本人的问卷。请勿批量提交或绕过登录、验证和名额限制。</footer>
      </div>
      <dialog ref={permission} aria-labelledby="permission-title" aria-describedby="permission-note" className="permission">
        <h2 id="permission-title"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3Z"/><path d="M12 9v4m0 3v.3"/></svg>要开启自动提交吗？</h2>
        <p id="permission-note">本次授权仅用于这份问卷，启动计划后生效。</p>
        <strong>{snap?.title || '未读到标题'}</strong>
        <div className="scope">
          <div><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12v16H6zM9 9h6m-6 5 2 2 4-4"/></svg><strong>填写并核对答案</strong><p>勾选已识别的协议，核对答案后点击提交。</p></div>
          <div><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10 21 3l-7 18-3-8-8-3zm8 3L21 3"/></svg><strong>确认提交</strong><p>助手会替你确认提交弹窗。遇到额外选项或验证码时，需要你处理。</p></div>
          <div><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><strong>查看结果</strong><p>提交后最多等待 30 秒，超时不会重复提交。</p></div>
        </div>
        <p>提交后可能无法修改，请先确认答案和协议内容。</p>
        <div className="actions">
          <button autoFocus onClick={() => permission.current?.close()}>取消</button>
          <button className="authorize" onClick={() => {
            if (autoAgree && !locked) { setAutoSubmit(true); setRiskAccepted(false); }
            permission.current?.close();
          }}>确认开启</button>
        </div>
      </dialog>
      <style>{css + dropdownCss + appearance + draftCss}</style>
    </div>
  );
}
const css = `
:root{font:14px/1.55 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:#f3f6f5;color:#1d3330;--accent:#096d5a;--muted:#586c68;--line:#dce5e2}
*{box-sizing:border-box}body{margin:0}body,button,input,select,label{user-select:text}
.content{max-width:1160px;margin:auto;padding:0 32px 24px;overflow-wrap:anywhere}
header,h1,h2,form,.check,.log-head,.log-head button{display:flex;align-items:center;gap:10px}
header .gear{margin-left:auto;font-size:24px;padding:0;width:40px;min-height:36px;background:transparent;border-color:transparent;color:var(--muted)}header .gear:hover{background:#dbede6;color:var(--accent)}
html{scroll-padding-top:44px}
.titlebar{position:sticky;top:0;z-index:5;background:#f3f6f5;-webkit-app-region:drag}
.titlebar:is([data-platform=darwin],[data-platform=win32]){height:32px;border-bottom:1px solid var(--title-line,#096d5a24)}
body:has(dialog[open]) .titlebar{-webkit-app-region:no-drag}
@media(prefers-color-scheme:dark){.titlebar{background:#101b18;--title-line:#78ddbf24}}
header{min-height:84px}h1,h2,p{margin:0}h1{font-size:23px}h1 svg{width:36px;color:var(--solid)}
header .muted{border-left:1px solid var(--line);padding-left:14px;margin-left:4px}
.muted,small,footer,.log{color:var(--muted);font-size:13px;font-weight:400}
main{display:grid;grid-template-columns:minmax(0,1fr) 338px;gap:18px}
.card{border:1px solid var(--line);background:white;border-radius:16px;padding:22px 24px;box-shadow:0 3px 8px #103d3005}
.link{grid-column:1/-1}h2{font-size:17px;margin-bottom:16px}h2 b{font:600 14px/26px system-ui;text-align:center;width:26px;border-radius:8px;background:#daf3e9;color:var(--accent)}
small{margin-left:auto}p{margin-top:10px}
input,select,button{font:inherit;color:inherit;border:1px solid #c5d2cf;background:white;padding:9px 12px;border-radius:9px;min-height:44px;max-width:100%;min-width:0}
input,select{width:100%}form input{flex:1}input::placeholder{color:#697a76}
:focus-visible{outline:3px solid #69bba6;outline-offset:2px}
button{cursor:pointer;font-weight:550;padding:9px 20px;transition:background .15s}
button:hover:enabled{background:#edf5f2}
.primary{background:var(--accent);color:white;border:none}.primary:hover:enabled{background:#045345}
button:disabled{cursor:default;background:#e6edeb;color:#586c68}form .primary:disabled{background:#407d70;color:white}
.empty{display:flex;align-items:center;justify-content:center;flex-direction:column;gap:8px;min-height:268px}
.empty svg{margin-bottom:12px}.empty strong{font-size:16px;font-weight:550}
fieldset{padding:0;border:0;margin:0;min-width:0}
.schedule{position:sticky;top:44px}.schedule>button{width:100%;margin-top:18px}.stop,.err{color:#ab3824}
label{display:block}input[type=datetime-local],label>input:not([type]){display:block;margin:6px 0}
.check,.opt{cursor:pointer;min-height:40px}.opt{display:inline-flex;align-items:center;margin-right:14px;gap:6px}
input[type=checkbox]{accent-color:var(--accent);width:17px;height:17px;min-height:0;flex:none;margin:0}
.risk{align-items:flex-start;border-top:1px solid var(--line);margin-top:12px;padding-top:12px;font-size:13px}.risk input{margin-top:2px}
.schedule .muted{margin:4px 0}.statusline{text-align:center;font-size:13px;color:var(--muted);margin-top:12px}.statusline strong,.meta{color:var(--accent)}
table{border-collapse:collapse;width:100%;table-layout:fixed}th,td{text-align:left;padding:12px 6px;border-bottom:1px solid var(--line)}
th,td:nth-child(2){font-size:13px;color:var(--muted);font-weight:400}th:first-child{width:34%}th:nth-child(2){width:18%}
.log{margin-top:18px;padding:14px 24px 18px}
.log-head{margin-bottom:9px;padding-bottom:10px;border-bottom:1px solid var(--line)}
.log-head span{margin-left:auto}.log-head button{gap:6px;padding:6px 12px;min-height:36px;color:var(--accent)}
.log-head button:disabled{color:var(--muted);background:#f4f6f5;border-color:var(--line)}
.log h2{margin:0;font-size:15px;color:#243d37;flex:none}
.log [role=log]{max-height:150px;overflow:auto;line-height:2;flex:1}.log [role=log] div:first-child{color:var(--accent)}
footer{padding:16px 0;text-align:center}
.permission{width:min(470px,92vw);border:0;border-radius:22px;padding:26px;color:#202628;box-shadow:0 22px 80px #14252133}
.permission::backdrop{background:#12242059}.permission h2{font-size:20px;margin-bottom:12px}.permission p{color:#58636a;margin:4px 0;font-size:14px}
.permission>strong{display:block;margin:8px 0;overflow-wrap:anywhere}.scope{background:#f4f5f6;border-radius:14px;padding:0 16px;margin:16px 0}
.scope>div{padding:12px 0 12px 36px;position:relative}.scope svg{width:24px;position:absolute;left:0;top:calc(50% - 12px);fill:none;stroke:var(--accent);stroke-width:1.8;stroke-linejoin:round;stroke-linecap:round}.scope>div+div{border-top:1px solid #dfe3e6}.scope p{margin:2px 0 0;font-size:13px}
.actions{display:flex;justify-content:flex-end;gap:12px;margin-top:22px}.actions button{border:0;border-radius:24px;background:#f1f2f3;min-width:92px}
.actions .authorize{color:#ac261b;background:#ffe4df}.actions .authorize:hover:enabled{background:#ffd4cb}
@media(max-width:960px){.content{padding:0 16px 20px}.card{padding:18px}main{grid-template-columns:minmax(0,1fr) 300px}}
@media(max-width:800px){header{min-height:68px}main{display:flex;flex-direction:column}.empty{min-height:160px}.empty svg{height:65px}.schedule{position:static}}
`;
createRoot(document.getElementById('root')!).render(<App />);
