import React, { useId, useLayoutEffect, useRef, useState } from 'react';

interface Props {
  label: string;
  value: string;
  disabled?: boolean;
  options: { id: string; label: string; enabled?: boolean }[];
  onChange(value: string): void;
}

export function Dropdown({label, value, disabled, options, onChange}: Props) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(-1);
  const selected = options.findIndex(o => o.id === value);
  const open = active >= 0;
  const enabled = options.map((o,i) => o.enabled !== false ? i : -1).filter(i => i >= 0);
  const start = enabled.includes(selected) ? selected : enabled[0] ?? -1;

  useLayoutEffect(() => {
    if (!open) return;
    const anchor = button.current!;
    const menu = list.current!;
    if (anchor.matches(':disabled')) { setActive(-1); return; }
    const position = () => {
      const rect = anchor.getBoundingClientRect();
      menu.style.width = rect.width + 'px';
      const below = window.innerHeight - rect.bottom - 14;
      const above = rect.top - 14;
      const up = below < Math.min(252, menu.scrollHeight + 2) && above > below;
      menu.style.maxHeight = Math.min(252, up ? above : below) + 'px';
      menu.style.left = rect.left + 'px';
      menu.style.top = (up ? rect.top - menu.offsetHeight - 6 : rect.bottom + 6) + 'px';
    };
    const outside = (e: Event) => {
      if (!anchor.contains(e.target as Node) && !menu.contains(e.target as Node)) setActive(-1);
    };
    menu.showPopover();
    position();
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', outside, true);
    window.addEventListener('resize', position);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('scroll', outside, true);
      window.removeEventListener('resize', position);
      if (menu.matches(':popover-open')) menu.hidePopover();
    };
  }, [open, disabled]);

  useLayoutEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({block:'nearest'});
  }, [active]);

  function choose(i: number) {
    const item = options[i];
    if (!item || item.enabled === false || button.current?.matches(':disabled')) return;
    setActive(-1);
    if (item.id !== value) onChange(item.id);
  }

  return <>
    <button ref={button} type="button" className="dropdown" role="combobox" aria-label={label}
      aria-controls={id} aria-expanded={open} aria-haspopup="listbox"
      aria-activedescendant={open ? id + '-' + active : undefined}
      disabled={disabled || !enabled.length} onBlur={() => setActive(-1)}
      onClick={() => setActive(open ? -1 : start)}
      onKeyDown={e => {
        if (e.key === 'Tab') { setActive(-1); return; }
        if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setActive(-1); return; }
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (open) choose(active); else setActive(start);
        } else if (['ArrowDown','ArrowUp','Home','End'].includes(e.key)) {
          e.preventDefault();
          const next = enabled.indexOf(active) + (e.key === 'ArrowDown' ? 1 : -1);
          if (e.key === 'Home') setActive(enabled[0]!);
          else if (e.key === 'End') setActive(enabled[enabled.length - 1]!);
          else setActive(open ? enabled[next] ?? active : start);
        }
      }}>
      <span>{options[selected]?.label}</span>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
    </button>
    <div id={id} popover="manual" ref={list} role="listbox" aria-label={label} className="dropdown-list"
      onMouseDown={e => e.preventDefault()}>
      {options.map((o,i) => <div id={id+'-'+i} key={o.id} role="option" aria-disabled={o.enabled === false}
        aria-selected={selected === i} data-active={i === active} onClick={() => choose(i)}>
        {o.label}
        {selected === i && <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3.5 3.5L13 5"/></svg>}
      </div>)}
    </div>
  </>;
}

export const dropdownCss = `
button.dropdown{width:100%;font-weight:400;text-align:left;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;user-select:none}
.dropdown svg,.dropdown-list svg{flex:none;fill:none;stroke:var(--accent);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
button.dropdown[aria-expanded=true]{outline:none;background:white;border-color:var(--accent);box-shadow:0 0 0 3px #096d5a15}
.dropdown[aria-expanded=true] svg{transform:rotate(180deg)}
.dropdown-list{position:fixed;inset:auto;margin:0;padding:4px;border:1px solid var(--line);border-radius:11px;color:#1d3330;background:white;box-shadow:0 6px 22px #143e3521;overflow:auto;overscroll-behavior:contain;user-select:none}
.dropdown-list [role=option]{display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:34px;padding:6px 9px;overflow-wrap:anywhere;border-radius:7px;cursor:pointer}
.dropdown-list [aria-selected=true]{color:var(--accent);font-weight:550}
.dropdown-list [data-active=true]{background:#e3f4ee}
.dropdown-list [role=option]:hover{background:#edf5f2}
.dropdown-list [aria-disabled=true]{opacity:.5;cursor:default}
`;
