import { createPortal } from 'react-dom';
import React, {useEffect,useRef} from 'react';

export function DraftTools({blocked,canSave,dirty,open,save}:{
  blocked:boolean; canSave:boolean; dirty:boolean; open:()=>void; save:(as:boolean)=>void;
}) {
  const menu=useRef<HTMLDivElement>(null);
  const confirm=useRef<HTMLDialogElement>(null);
  const mac=window.gah.platform==='darwin';
  const mod=mac?'⌘':'Ctrl+';
  function act(action:'open'|'save'|'as') {
    menu.current?.hidePopover();
    if (blocked || document.querySelector('dialog[open]')) return;
    if (action==='open') {
      if (dirty) confirm.current?.showModal();
      else open();
    } else if (canSave) save(action==='as');
  }
  useEffect(()=>{
    function key(e:KeyboardEvent) {
      if (!(mac?e.metaKey:e.ctrlKey) || e.altKey || e.isComposing) return;
      if (e.code!=='KeyS' && (e.code!=='KeyO'||e.shiftKey)) return;
      e.preventDefault();
      if (!e.repeat) act(e.code==='KeyO'?'open':e.shiftKey?'as':'save');
    }
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  });
  return <div className="draft-tools">
    <button type="button" disabled={blocked} popoverTarget="draft-actions" onClick={e=>{
      const rect=e.currentTarget.getBoundingClientRect();
      const style=menu.current!.style;
      style.right=(innerWidth-rect.right)+'px';
      style.top=(rect.bottom+5)+'px';
    }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>
      草稿<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="m2 4 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5"/></svg>
    </button>
    <div id="draft-actions" ref={menu} popover="auto">
      <button onClick={()=>act('open')}>打开…<kbd>{mod}O</kbd></button>
      <button disabled={!canSave} onClick={()=>act('save')}>保存<kbd>{mod}S</kbd></button>
      <button disabled={!canSave} onClick={()=>act('as')}>另存为…<kbd>{mac?'⇧⌘':'Ctrl+Shift+'}S</kbd></button>
      <small>草稿以明文保存网址、题目和答案</small>
    </div>
    {createPortal(<dialog ref={confirm} className="permission" aria-label="打开其他草稿">
      <strong>当前答案还没保存</strong>
      <p>打开其他草稿会替换当前答案。你可以先取消，再保存当前草稿。</p>
      <div className="actions">
        <button onClick={()=>confirm.current?.close()}>取消</button>
        <button className="authorize" onClick={()=>{confirm.current?.close(); open();}}>继续打开</button>
      </div>
    </dialog>,document.body)}
  </div>;
}

export const draftCss=`
.link-heading{display:flex;align-items:center;margin-bottom:12px;gap:10px}
.link-heading h2{margin:0}
.draft-tools{margin-left:auto}
.draft-tools>button,#draft-actions button{display:flex;align-items:center;gap:7px;background:transparent;color:var(--accent);border:none;min-height:34px;font-size:14px;padding:5px 9px}
#draft-actions{position:fixed;inset:auto;margin:0;padding:5px;background:var(--surface,white);color:inherit;border-radius:12px;border:1px solid var(--line);box-shadow:0 6px 22px #143e3521}
#draft-actions button{color:inherit;width:100%;font-weight:450;gap:24px}
#draft-actions button:disabled{opacity:.5}
.draft-tools>button:hover:enabled,#draft-actions button:hover:enabled{background:var(--soft)}
#draft-actions kbd{margin-left:auto;color:var(--muted);font:12px system-ui}
#draft-actions small{display:block;padding:8px 9px 4px;font-size:12px;border-top:1px solid var(--line);margin-top:4px}
.link .draft-note{color:var(--accent);overflow-wrap:anywhere}
`;
