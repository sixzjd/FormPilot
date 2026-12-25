/**
 * In-page inspection/filling engine. This function is serialized by Playwright
 * and executed in the form page; it must be fully self-contained.
 */
export type EngineAction = 'inspect' | 'fill' | 'setOption' | 'clickSubmit' | 'clickDialogButton' | 'clearDialogs' | 'getBodyText';

export interface EngineArg {
  bindings?: unknown;
  questionKey?: string;
  optionId?: string;
  label?: string;
  expectedText?: string;
  expectedUrl?: string;
}

export function runInPage(action: EngineAction, arg: EngineArg = {}): unknown {
  const textOf = (e: Element | null | undefined): string => (e?.textContent || '').replace(/\s+/g, ' ').trim();
  const cleanLabel = (raw: string): string =>
    raw.replace(/\s+/g, ' ').replace(/^[*＊\s]+/, '')
      .replace(/^\d{1,3}\s*[.、)）]\s*/, '')
      .replace(/^\d{1,3}\s+(?=\S)/, '')
      .replace(/^\d{1,3}\s*(?=[*＊])/, '')
      .replace(/^[?？]?\s*[*＊]?\s*(?:必填|选填)\s*/, '')
      .replace(/[*＊]\s*$/, '').trim();
  const reqLabel = (raw: string): string => raw.replace(/\s+/g, '').replace(/^[*＊]+/, '');
  const visible = (e: Element): boolean => {
    const el = e as HTMLElement;
    if (!el.getClientRects || el.getClientRects().length === 0) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const bodyText = (): string => document.body?.innerText || '';
  const includesAny = (text: string, parts: string[]): boolean => parts.some(p => text.includes(p));
  const LOGIN_PROMPTS = ['收集表登录后才能填写', '登录后才能填写', '请登录后填写', '请先登录', '登录后继续', '登录后再填写', '登录后填写', 'Login to continue'];
  const LOCKED_PROMPTS = ['收集暂未开始', '收集尚未开始', '收集未开始', '尚未开始收集', '问卷暂未开始', '问卷尚未开始', '填写尚未开始', '未到开放时间'];
  const CLOSED_PROMPTS = ['收集已结束', '收集已截止', '已暂停收集', '暂停收集', '已停止收集', '已停止', '停止回收', '暂停回收', '停止提交', '已达收集上限', '已达填写上限', '已达上限', '已截止', '已关闭', '问卷已结束', '提交将不记录数据', '报名已满'];
  const SUBMITTED_PROMPTS = ['已提交', '提交成功', '提交已完成', '你已提交1份', '你已提交 1 份', '你已提交过', '已收集15份结果', '填写成功', '问卷到此结束，感谢您的参与'];
  const CONFIRM_PROMPTS = ['确认提交', '确定要提交', '是否提交', '确认要提交', '确认提交你的结果吗', '确认提交吗', '确定要提交吗', '是否确认提交', '提交后不可修改', '确定提交'];
  const CANCEL_LABELS = ['取消', '再想想', '暂不提交'];
  const SUBMIT_LABELS = ['提交', '立即提交', '提交问卷', '提交报名', '提交表单', '提交结果'];
  const compact = (raw: string): string => raw.replace(/\s+/g, '');
  const wjxHost = /^(?:www\.)?wjx\.(?:cn|com|top)$/.test(location.hostname);
  const wjxId = wjxHost ? location.pathname.match(/^\/(?:vm|vj|m|jq|hj|v)\/([a-z0-9_-]+)\.aspx\/?$/i)?.[1] : undefined;
  const wjxResult = wjxHost && /^\/wjx\/join\/complete\.aspx$/i.test(location.pathname);
  const wjxRow = (el: Element) => wjxId ? el.closest('.ui-radio, .ui-checkbox') : null;
  const tenantForm = location.hostname.endsWith('.jsjform.com') && /^\/f\/[A-Za-z0-9_-]+\/?$/.test(location.pathname);
  const statsPage = location.hostname === 'docs.qq.com' && /^#\/result(?:[/?]|$)/.test(location.hash);
  const QUESTION_CONTAINERS = wjxId ? '.field[topic]' : (tenantForm ? '[class*="j-field-field_"], ' : '') + '.question, .field, .ant-form-item, .form-item, .question-item, .form-question, .j-form-item, .field-item, .question-wrapper, .form-group-question, .ksapc-questions-write-container';

  // ---------- dialogs ----------
  const dialogSelectors = '[role="dialog"], [role="alertdialog"], .dui-modal, .ant-modal, .modal, [class*="modal-container"], [class*="modal-dialog"], [class*="submit-dialog"], [class*="confirm-dialog"]';
  const visibleDialogElements = (): Element[] => {
    const all = Array.from(document.querySelectorAll(dialogSelectors));
    // Prefer the outermost visible dialog element to avoid duplicated child matches.
    const vis = all.filter(visible);
    return vis.filter(el => !vis.some(other => other !== el && other.contains(el)));
  };
  const dialogInfo = (el: Element) => {
    // Controls are never part of the approved prompt. Any additional choice
    // makes the dialog ineligible for automatic confirmation; the helper does
    // not read, change, or infer consent for such a control.
    const extraChoiceSelector = 'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]), select, textarea, [contenteditable="true"], [role="checkbox"], [role="radio"], [role="combobox"], [role="switch"], [role="listbox"], [role="textbox"], [role="slider"]';
    const extraChoice = !!el.querySelector(extraChoiceSelector);
    const messageEl = el.cloneNode(true) as Element;
    messageEl.querySelectorAll('input, select, textarea').forEach(n => {
      const wrapper = n.closest('label, .ant-checkbox-wrapper, .dui-checkbox, .ant-radio-wrapper, .dui-radio');
      if (wrapper && messageEl.contains(wrapper)) wrapper.remove(); else n.remove();
    });
    messageEl.querySelectorAll('[contenteditable="true"], [role="checkbox"], [role="radio"], [role="combobox"], [role="switch"], [role="listbox"], [role="textbox"], [role="slider"]').forEach(n => n.remove());
    messageEl.querySelectorAll('button, [role="button"], .dui-button, .ant-btn, a').forEach(n => n.remove());
    const text = textOf(messageEl) || textOf(el);
    const buttons = Array.from(el.querySelectorAll('button, [role="button"], .dui-button, .ant-btn, a'))
      .filter(b => visible(b) && compact(textOf(b)).length > 0 && compact(textOf(b)).length <= 16)
      .map(b => compact(textOf(b)));
    const uniqueButtons = [...new Set(buttons)];
    let kind: 'submit_confirm' | 'collection_not_started' | 'submitted_notice' | 'other' = 'other';
    if (includesAny(text, CONFIRM_PROMPTS) && uniqueButtons.some(b => b === '确认' || b === '确定' || b === '确认提交' || b === '确定提交')) kind = 'submit_confirm';
    else if (includesAny(text, LOCKED_PROMPTS) && buttons.length > 0) kind = 'collection_not_started';
    else if (includesAny(text, SUBMITTED_PROMPTS) && uniqueButtons.length <= 2) kind = 'submitted_notice';
    return { kind, text, buttons, ...(extraChoice ? { extraChoice: true } : {}) };
  };
  // WPS shows a "continue previous fill" recovery hint on every revisit. It
  // is unrelated to submission and must not be treated as an unknown dialog;
  // the user's real submit confirmation is handled separately.
  const isWpsResumeHint = (text: string): boolean =>
    /接着上次|继续填写|上次填写时间/.test(text) && !includesAny(text, CONFIRM_PROMPTS);
  const getDialogs = () => visibleDialogElements().map(dialogInfo).filter(d => !isWpsResumeHint(d.text));

  // ---------- question containers ----------
  const controlSelector = 'textarea, input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), select, [role="radio"], [role="checkbox"], [role="combobox"]';
  const interactiveVisible = (el: Element): boolean => {
    if (visible(el)) return true;
    // Ant Design hides the native radio/checkbox input and draws its visible
    // label wrapper instead. It is still a real control the user can click.
    if (el.matches('input[type="radio"], input[type="checkbox"]')) {
      const row = wjxRow(el);
      if (row) return visible(row);
      const lab = el.closest('label');
      return !!lab && visible(lab);
    }
    return false;
  };
  const controlsIn = (root: Element): Element[] => {
    const all = Array.from(root.querySelectorAll(controlSelector)).filter(interactiveVisible);
    // Ignore hidden native radio/checkbox duplicates if a role control exists.
    return all.filter(c => {
      if (c.matches('[role="radio"], [role="checkbox"]')) {
        return !all.some(o => o !== c && o.contains(c));
      }
      if (c.matches('input[type="radio"], input[type="checkbox"]')) {
        // Keep native input only when no role-based equivalent in the same label/container.
        const pare = c.closest('label');
        if (pare && pare.querySelector('[role="radio"], [role="checkbox"]')) return false;
      }
      return true;
    });
  };
  const labelFor = (container: Element): string | null => {
    // WPS question title container includes a helper note ("如：2023级");
    // use the explicit main title element so question identity stays stable.
    const explicit = container.querySelector(wjxId ? '.topichtml' : '.ksapc-question-title-title');
    if (explicit && visible(explicit)) {
      const t = cleanLabel(textOf(explicit));
      if (t) return t;
    }
    const sels = ['.question-title', '.field-label', '.ant-form-item-label', '.question-label', '.form-question-title', '.ksapc-question-title', 'legend', 'h3', 'h4', 'h5',
      '[class*="question-title"]', '[class*="field-label"]', '[class*="item-label"]', '[class*="question-label"]', '[class*="form-label"]',
      '[class*="title"]', '[class*="label"]'];
    const matches: Element[] = [];
    for (const s of sels) { matches.push(...Array.from(container.querySelectorAll(s))); }
    for (const el of matches) {
      if (!visible(el)) continue;
      // Skip labels that only belong to an option/checkbox.
      if (el.matches('label')) continue;
      if (el.closest('[role="dialog"], .dui-modal, .ant-modal')) continue;
      const raw = cleanLabel(textOf(el));
      if (raw.length >= 1 && raw.length <= 80) return raw;
    }
    return null;
  };
  const isRequired = (container: Element): boolean => {
    if (wjxId && container.getAttribute('req') === '1') return true;
    if (container.querySelector('[aria-required="true"], [required], [class*="required"]')) return true;
    const cls = String(container.className || '');
    if (/required|must/i.test(cls)) return true;
    const txt = textOf(container);
    if (/^[*＊]/.test(txt) || txt.includes('*')) return true;
    return false;
  };
  const optionEls = (container: Element, kind: 'radio' | 'checkbox'): Element[] => {
    const roleSel = kind === 'radio' ? '[role="radio"]' : '[role="checkbox"]';
    const nativeSel = kind === 'radio' ? 'input[type="radio"]' : 'input[type="checkbox"]';
    const roles = Array.from(container.querySelectorAll(roleSel)).filter(visible);
    if (roles.length) return roles;
    return Array.from(container.querySelectorAll(nativeSel)).filter(el => {
      const lab = el.closest('label');
      return interactiveVisible(el) || (!!lab && visible(lab));
    });
  };
  const fieldOptions = (container: Element, kind: string) => {
    if (kind === 'confirm') return [...optionEls(container, 'radio'), ...optionEls(container, 'checkbox')];
    return optionEls(container, kind === 'multiple' ? 'checkbox' : 'radio');
  };
  const optionLabel = (el: Element): string => {
    if (el.matches('[role="radio"], [role="checkbox"]')) {
      const inner = textOf(el);
      if (inner) return inner.replace(/\s+/g, ' ').trim();
      const id = el.getAttribute('aria-labelledby');
      if (id) { const ref = document.getElementById(id); if (ref) return textOf(ref).trim(); }
      const aria = el.getAttribute('aria-label');
      if (aria) return aria.trim();
      return '';
    }
    const row = wjxRow(el);
    if (row) return textOf(row.querySelector('.label, label'));
    const native = el as HTMLInputElement;
    if (native.id) {
      const lab = document.querySelector('label[for="' + CSS.escape(native.id) + '"]');
      if (lab) return cleanLabel(textOf(lab));
    }
    const lab = el.closest('label');
    if (lab) return textOf(lab);
    const par = el.parentElement;
    return par ? textOf(par) : '';
  };
  const optionSelected = (el: Element): boolean => {
    if (el instanceof HTMLInputElement) return el.checked || !!wjxRow(el)?.querySelector('.jqchecked');
    return el.getAttribute('aria-checked') === 'true' || el.classList.contains('checked') || el.classList.contains('selected') ||
      el.className.toString().includes('checked') || el.closest('label')?.className.toString().includes('checked') || false;
  };
  const optionEnabled = (el: Element): boolean => {
    if (el instanceof HTMLInputElement) return !el.disabled;
    return el.getAttribute('aria-disabled') !== 'true' && visible(el);
  };
  const fieldKind = (label: string, controls: Element[], container: Element): 'text' | 'textarea' | 'phone' | 'single' | 'multiple' | 'select' | 'confirm' => {
    const confirmPattern = /我已确认|确认符合|我确认|我已阅读|阅读并同意|我同意|承诺|真实性负责|自愿报名/;
    if (confirmPattern.test(label) && container.querySelector('[role="radio"], [role="checkbox"], input[type="radio"], input[type="checkbox"]')) return 'confirm';
    if (controls.length === 0) return 'text';
    const first = controls[0]!;
    if (first.tagName === 'SELECT' || first.getAttribute('role') === 'combobox') return 'select';
    if (controls.some(c => c.matches('[role="radio"], input[type="radio"]'))) return 'single';
    if (controls.some(c => c.matches('[role="checkbox"], input[type="checkbox"]'))) return 'multiple';
    if (container.querySelector('.ant-select, .t-select, [class*="select-wrapper"], [class*="select-container"]')) return 'select';
    if (/手机号|手机号码|电话|联系方式/.test(label)) return 'phone';
    if (first.tagName === 'TEXTAREA') return 'textarea';
    return 'text';
  };
  const collectCandidateContainers = (): Element[] => {
    let cands = Array.from(document.querySelectorAll(QUESTION_CONTAINERS)).filter(el => visible(el) && el.querySelector(controlSelector));
    // Remove nested duplicates.
    cands = cands.filter(el => !cands.some(other => other !== el && other.contains(el)));
    // Containers must have a title or recognised class.
    const withTitles = cands.filter(c => labelFor(c) !== null);
    if (wjxId || withTitles.length) return withTitles;
    // Generic fallback: climb from each visible control to a nearby ancestor that has a visible label.
    const groups: Element[] = [];
    for (const c of Array.from(document.querySelectorAll(controlSelector)).filter(visible)) {
      if (!c.matches('textarea, select, input:not([type="radio"]):not([type="checkbox"]), [role="combobox"]')) continue;
      let p: Element | null = c;
      for (let d = 0; d < 7 && p; d += 1) {
        if (labelFor(p) !== null && p !== document.body) { if (!groups.includes(p)) groups.push(p); break; }
        p = p.parentElement;
      }
    }
    return groups;
  };
  const readFields = () => {
    const containers = collectCandidateContainers();
    const usedKeys = new Set<string>();
    const fields = [] as Array<Record<string, unknown>>;
    containers.forEach((container, i) => {
      const label = labelFor(container);
      if (!label) return;
      const controls = controlsIn(container);
      const kind = fieldKind(label, controls, container);
      // Key from stable per-form question structure (visible question ordinal); never reorder-dependent random ids.
      const key = 'q' + (wjxId ? container.getAttribute('topic') : i);
      if (usedKeys.has(key)) return;
      usedKeys.add(key);
      const options: Array<Record<string, unknown>> = [];
      let value: string | undefined;
      let enabled = true;
      let visibleFlag = true;
      if (kind === 'confirm' || kind === 'single' || kind === 'multiple') {
        const els = fieldOptions(container, kind);
        els.forEach((el, idx) => {
          const lab = kind === 'confirm' ? cleanOptionExact(optionLabel(el)) : cleanOptionExact(optionLabel(el));
          if (!lab) return;
          options.push({ id: 'o' + idx, label: lab, selected: optionSelected(el), enabled: optionEnabled(el) });
        });
        enabled = options.some(o => o.enabled !== false);
        // confirm container may hold a group of radios or a single checkbox.
        if (kind === 'confirm' && options.length === 0) options.push({ id: 'o0', label: '', selected: false, enabled: false });
        visibleFlag = visible(container);
        if (!controls.some(c => visible(c)) && options.length === 0) visibleFlag = false;
      } else if (kind === 'select') {
        const sel = controls.find(c => c.tagName === 'SELECT') as HTMLSelectElement | undefined;
        const combo = controls.find(c => c.getAttribute('role') === 'combobox');
        if (sel) {
          Array.from(sel.options).forEach((o, idx) => {
            if (!o.label || (wjxId && idx === 0 && (!o.value || /^[-—\s]*请选择/.test(o.label)))) return;
            options.push({ id: 'o' + idx, label: o.label.trim(), selected: o.selected, enabled: !o.disabled });
          });
          value = String(options.find(o => o.selected)?.label ?? '');
          enabled = !sel.disabled;
          visibleFlag = visible(sel);
        } else {
          // Custom t-design / Ant Design comboboxes are exposed as select kind
          // with visible options only when an actual open list of selected
          // labels is read; otherwise public snapshots mark them unavailable,
          // which keeps the runner paused instead of pretending success.
          const customInput = controls.find(c => c.matches('input')) as HTMLInputElement | undefined;
          value = customInput ? customInput.value : (combo ? textOf(combo) : '');
          enabled = false;
          visibleFlag = controls.some(c => visible(c)) || (combo ? visible(combo) : false);
        }
      } else {
        const inp = controls.find(c => c.matches('textarea, input')) as HTMLInputElement | HTMLTextAreaElement | undefined;
        if (inp) {
          value = inp.value ?? '';
          enabled = !inp.disabled && !inp.readOnly && visible(inp);
          visibleFlag = visible(inp);
          if ((inp as HTMLInputElement).type === 'radio' || (inp as HTMLInputElement).type === 'checkbox') {
            value = (inp as HTMLInputElement).checked ? 'checked' : '';
          }
        } else {
          enabled = false; visibleFlag = false;
        }
      }
      const required = isRequired(container) || /^[*＊]/.test(textOf(container).slice(0, 5));
      fields.push({ key, label, kind, required, ...(options.length ? { options } : {}), ...(value !== undefined ? { value } : {}), visible: visibleFlag, enabled });
    });
    return fields;
  };
  // Preserve exact option wording for confirmation checks; strip only outer whitespace and common option letters.
  const cleanOptionExact = (raw: string): string => {
    const s = raw.replace(/\s+/g, ' ').trim();
    return s.replace(/^[A-Fa-f][.、．)）]\s*/, '').trim();
  };
  const submitButton = (): HTMLButtonElement | null => {
    const dialogs = visibleDialogElements();
    const btns = Array.from(document.querySelectorAll(wjxId ? '#ctlNext, #submit_button, #divSubmit .submitbtn, #divSubmit input[type=submit]' : 'button, [role="button"], input[type="submit"]')) as HTMLButtonElement[];
    for (const b of btns) {
      if (!visible(b)) continue;
      if (dialogs.some(d => d.contains(b))) continue;
      if (b.closest('[role="dialog"], .dui-modal, .ant-modal')) continue;
      const txt = textOf(b) || (b instanceof HTMLInputElement ? b.value : '');
      if (!SUBMIT_LABELS.includes(compact(txt))) continue;
      if (b.disabled || b.getAttribute('aria-disabled') === 'true') continue;
      return b;
    }
    return null;
  };
  const headerLoginVisible = (): boolean => {
    const els = Array.from(document.querySelectorAll('button, a, [role="button"]')).filter(visible);
    return els.some(e => /^(登录腾讯文档|登录|立即登录|请登录)$/.test(textOf(e)));
  };
  const unsupportedWjx = () => {
    if (!wjxId) return false;
    return Array.from(document.querySelectorAll('.field[topic]')).filter(visible).some(field => {
      const type = field.getAttribute('type');
      if (type && !['1', '2', '3', '4', '7'].includes(type)) return true;
      const controls = controlsIn(field);
      const choices = controls.filter(c => c.matches('input[type=radio], input[type=checkbox]'));
      return !labelFor(field) || (choices.length ? choices.length !== controls.length ||
        choices.some(c => !optionLabel(c)) : controls.length !== 1);
    });
  };
  const inspect = () => {
    const body = bodyText();
    let fields: Array<Record<string, unknown>> = [];
    try { if (!statsPage) fields = readFields(); } catch { fields = []; }
    const dialogs = getDialogs();
    const editables = fields.filter(f => f.enabled === true);
    const url = location.href;
    let login: 'logged_in' | 'login_required' | 'unknown' = 'unknown';
    const hasLoginPrompt = includesAny(body, LOGIN_PROMPTS);
    // An explicit page login wall wins over the pseudo-enabled confirm checkbox
    // seen on Tencent Docs' logged-out preview. Check the page message first.
    // WPS may keep fields visually editable behind a login banner. An
    // explicit login prompt anywhere on the page always wins; never let a
    // later branch overwrite the sign-in requirement.
    if (hasLoginPrompt) login = 'login_required';
    else if (fields.length > 0 && fields.some(f => f.enabled === true)) login = 'logged_in';
    else if (fields.length > 0 && fields.every(f => f.enabled === false) && headerLoginVisible() && !includesAny(body, LOCKED_PROMPTS)) login = 'login_required';
    else if (fields.length > 0 && headerLoginVisible() && (includesAny(body, ['登录后填写', '登录后才能填写']))) login = 'login_required';
    else login = fields.length > 0 ? 'logged_in' : 'unknown';

    const submit = submitButton();
    const unsupported = unsupportedWjx();
    const multiPage = wjxId && !submit && fields.length && Array.from(document.querySelectorAll('#divNext, #ctlNext, .nextpage')).some(el => visible(el) && /下一页/.test(textOf(el)));
    const lockedByPrompt = (wjxId && /问卷还未开始|问卷未到开始时间|问卷尚未发布/.test(body)) || includesAny(body, LOCKED_PROMPTS) || dialogs.some(d => d.kind === 'collection_not_started');
    const submittedByUrl = /^#\/(?:submit-result|submit-success)(?:[/?]|$)/.test(location.hash) || /\/submit-success\/?$/.test(location.pathname);
    const notices = Array.from(document.querySelectorAll('[role="alert"], [role="status"], .ant-message, .toast, .error-message, .ant-form-item-explain-error'))
      .filter(visible).map(textOf);
    notices.push(...dialogs.map(d => d.text));
    if (!fields.length && !submit) notices.push(body.trim());
    const submitError = notices.some(t => /^(?:提示[：:]?\s*)?(?:提交超时|请求超时|提交请求超时)/.test(t)) ? 'timeout'
      : notices.some(t => /^(?:提示[：:]?\s*)?(?:提交失败|提交未成功|未提交成功|无法提交|提交不成功|填写失败|请填写必填项)/.test(t)) ? 'failed' : undefined;
    const submittedByText = includesAny(body, SUBMITTED_PROMPTS) ||
      (wjxResult && /答卷已经提交|答卷已提交|感谢您的参与|问卷已完成/.test(body));
    let collection: 'locked' | 'open' | 'closed' | 'submitted' | 'unknown' = 'unknown';
    if (unsupported || multiPage || submitError || statsPage || dialogs.some(d => d.kind === 'submit_confirm' || d.kind === 'other')) collection = 'unknown';
    else if (submittedByUrl) collection = 'submitted';
    // Generic "submitted" words can appear in a question or notice. Only trust
    // the result screen when a submit control is gone AND no editable fields remain.
    else if (submittedByText && !submit && editables.length === 0) collection = 'submitted';
    else if (login === 'login_required') collection = 'unknown';
    else if ((wjxId && /问卷已停止|问卷已到期|问卷已被暂停|问卷已被删除/.test(body)) || includesAny(body, CLOSED_PROMPTS)) collection = 'closed';
    else if (lockedByPrompt) collection = 'locked';
    else if (submit && editables.length > 0) collection = 'open';
    else if (fields.length > 0 && fields.some(f => f.visible === true)) collection = 'locked';
    const unknownDialog = dialogs.some(d => d.kind === 'other');
    const title = (document.title
      || document.querySelector('.ksapc-form-write-title-name, .form-header__title, h1')?.textContent
      || '').trim();
    const platform = detectPlatformClient(url);
    const formId = detectFormIdClient(url);
    return { platform, formId, url, title, login, collection, fields, dialogs, unknownDialog, submitError,
      ...(unsupported || multiPage ? { error: '这份问卷有分页或暂不支持的题型，请在问卷窗口手动填写。' } : {}),
      canSubmit: !!submit && collection === 'open' };
  };
  const detectPlatformClient = (url: string): string => {
    try {
      const u = new URL(url); const h = u.hostname.toLowerCase();
      if (wjxId || wjxResult) return 'wjx';
      if (h === 'docs.qq.com' && u.pathname.startsWith('/form/')) return 'tencent_docs';
      if (h === 'wj.qq.com') return 'tencent_survey';
      if (tenantForm || h === 'jinshuju.net' || h === 'jinshuju.com' || h === 'jsj.top' || h.endsWith('.jinshuju.net')) return 'jinshuju';
      if ((h === 'f.wps.cn' || h === 'f.kdocs.cn') && u.pathname.includes('/ksform/')) return 'wps_forms';
      return 'unknown';
    } catch { return 'unknown'; }
  };
  const detectFormIdClient = (url: string): string => {
    try {
      const u = new URL(url);
      if (wjxId) return wjxId;
      if (u.hostname === 'docs.qq.com') return u.pathname.match(/\/form\/page\/([^/]+)/)?.[1] || '';
      if (u.hostname === 'wj.qq.com') return u.pathname.replace(/\/+$/, '').split('/').filter(Boolean).slice(-2).join('/');
      const parts = u.pathname.split('/').filter(Boolean); const i = parts.indexOf('f');
      if (i >= 0 && parts[i + 1]) return parts[i + 1] as string;
      if (u.pathname.includes('/ksform/w/write/')) return u.pathname.split('/ksform/w/write/')[1]?.split('/')[0] || u.pathname;
      return u.pathname;
    } catch { return ''; }
  };

  // ---------- actions ----------
  if (action === 'inspect') return inspect();
  if (action === 'getBodyText') return bodyText();

  if (unsupportedWjx()) throw new Error('问卷题型暂不支持');
  if (statsPage) throw new Error('当前是腾讯文档统计页，请打开填写链接');
  const findField = (questionKey: string): { container: Element; label: string; kind: string } | null => {
    const containers = collectCandidateContainers();
    const container = wjxId ? containers.find(c => 'q' + c.getAttribute('topic') === questionKey)
      : containers[Number(questionKey.replace(/^q/, ''))];
    if (!container) return null;
    const label = labelFor(container);
    if (!label) return null;
    const controls = controlsIn(container);
    return { container, label, kind: fieldKind(label, controls, container) };
  };

  if (action === 'fill') {
    const bindings = (arg.bindings || []) as Array<{ questionKey: string; kind: string; value: unknown }>;
    for (const b of bindings) {
      const f = findField(b.questionKey);
      if (!f) throw new Error('找不到题目：' + b.questionKey);
      if (f.kind === 'confirm' || f.kind === 'single' || f.kind === 'multiple' || f.kind === 'select') continue;
      const c = controlsIn(f.container).find(x => x.matches('textarea, input')) as HTMLInputElement | HTMLTextAreaElement | undefined;
      if (!c) throw new Error('找不到输入框：' + f.label);
      if (c.value) continue; // never overwrite here; runner checked conflicts already
      const val = Array.isArray(b.value) ? b.value.join(',') : String(b.value ?? '');
      c.focus();
      const proto = c instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(c, val);
      c.dispatchEvent(new Event('input', { bubbles: true }));
      c.dispatchEvent(new Event('change', { bubbles: true }));
      c.blur();
    }
    return true;
  }
  if (action === 'setOption') {
    const f = findField(String(arg.questionKey || ''));
    if (!f) throw new Error('找不到题目');
    const kind = f.kind === 'select' ? 'select' : f.kind === 'multiple' ? 'checkbox' : 'radio';
    if (kind === 'select') {
      const sel = controlsIn(f.container).find(x => x.tagName === 'SELECT') as HTMLSelectElement | undefined;
      if (!sel) throw new Error('找不到下拉选择');
      const opts = Array.from(sel.options);
      const opt = opts[Number(String(arg.optionId).replace(/^o/, ''))];
      if (!opt) throw new Error('找不到选项');
      sel.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex')!.set!;
      setter.call(sel, opt.index);
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      sel.blur();
      return true;
    }
    const els = fieldOptions(f.container, f.kind);
    const opt = els[Number(String(arg.optionId).replace(/^o/, ''))];
    if (!opt) throw new Error('找不到选项');
    if (optionSelected(opt)) return true;
    const row = wjxRow(opt);
    if (row) {
      const target = row.querySelector<HTMLElement>('.jqradio, .jqcheck, .label');
      if (!target || !visible(row) || !optionEnabled(opt)) throw new Error('选项不可用');
      target.click();
      return true;
    }
    const clickTarget = opt.matches('input[type="radio"], input[type="checkbox"]')
      ? (opt.closest('label') || opt) : opt;
    (clickTarget as HTMLElement).click();
    if (!optionSelected(opt) && clickTarget !== opt) (opt as HTMLElement).click();
    return true;
  }
  if (action === 'clickSubmit') {
    const b = submitButton();
    if (!b) throw new Error('找不到可用的提交按钮');
    b.scrollIntoView({ block: 'center' });
    b.focus();
    b.click();
    return true;
  }
  if (action === 'clickDialogButton') {
    const label = String(arg.label || '');
    const dlgs = visibleDialogElements().filter(el => !isWpsResumeHint(dialogInfo(el).text));
    if (arg.expectedText !== undefined) {
      const current = dlgs.length === 1 ? dialogInfo(dlgs[0]!) : undefined;
      if (location.href !== arg.expectedUrl || current?.kind !== 'submit_confirm' || current.extraChoice ||
          current.text !== arg.expectedText || current.buttons.filter(b => b === label).length !== 1) {
        throw new Error('提交弹窗已变化');
      }
    }
    for (const dlg of dlgs) {
      const btns = Array.from(dlg.querySelectorAll('button, [role="button"], .dui-button, .ant-btn, a')).filter(visible);
      const target = btns.find(b => compact(textOf(b)) === compact(label));
      if (target) { (target as HTMLElement).click(); return true; }
    }
    throw new Error('找不到弹窗按钮：' + label);
  }
  return null;
}
