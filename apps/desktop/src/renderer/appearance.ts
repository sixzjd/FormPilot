export const appearance = `
:root{color-scheme:light dark;--solid:#096d5a;--soft:#f5f8f7;--switch-off:#a3b6b1}
.paste{padding:8px 14px;color:var(--accent)}
.answer-progress{display:block;width:100%;height:5px;appearance:none;margin:-3px 0 10px;background:var(--line);border:0;border-radius:6px;overflow:hidden}
.answer-progress::-webkit-progress-bar{background:var(--line)}
.answer-progress::-webkit-progress-value{background:var(--accent);border-radius:6px}
.countdown{text-align:center;border:1px solid var(--line);border-radius:13px;padding:22px 6px;background:var(--soft);color:var(--muted);font-size:13px}
.countdown strong{display:block;margin:6px 0;color:var(--accent);font:600 36px/1.3 system-ui;font-variant-numeric:tabular-nums;letter-spacing:.04em}
.awake{border-top:1px solid var(--line);margin:16px 12px 0;padding-top:12px;color:var(--accent)}
.awake::before{display:inline-block;content:'';height:7px;width:7px;border-radius:50%;background:currentColor;margin:0 7px 2px 0}
@media (prefers-color-scheme:dark) {
 :root{--accent:#78ddbf;--solid:#187760;--muted:#afc5bf;--line:#344843;--soft:#20312d;--surface:#192823;--input:#12201c;--switch-off:#596b65;background:#101b18;color:#e7f2ee}
 .card,dialog.settings,body dialog.update,.permission,.dropdown-list{background:var(--surface);color:#e7f2ee}
 input,button,select,button.dropdown[aria-expanded=true]{background:var(--input);border-color:#45625a}
 input::placeholder{color:#9eb6ae}
 .primary,form .primary:disabled{background:var(--solid);color:white}
 .primary:hover:enabled{background:#1b846b}
 .primary:disabled,form .primary:disabled,button:disabled,.log-head button:disabled,.settings .authorize:disabled{background:#2b403a;color:#9bb1aa}
 .settings .set-group,.scope,.actions button{background:var(--soft)}
 .settings button.set-row:hover:enabled,button:hover:enabled,header .gear:hover,.dropdown-list [role=option]:hover{background:#2a433c}
 .dropdown-list [data-active=true],h2 b,.update .update-mark{background:#214c40}
 .log h2{color:#e7f2ee}
 .scope>div+div{border-color:var(--line)}
 .permission p{color:var(--muted)}
 .stop,.err,body .update [role=alert]{color:#ffa99a}
 .actions .authorize,.actions .authorize:hover:enabled{background:#593330;color:#ffc0b5}
 .update .update-mark.warning{color:#f7cd8c;background:#4b3b27}
 .settings::backdrop,.permission::backdrop,.update::backdrop{background:#030b09a3}
 h1 svg{color:#157760}
 .empty svg{opacity:.86}
}
`;
