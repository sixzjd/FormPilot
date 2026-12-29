import { normalizeFormUrl } from '../../../packages/core/src/patterns';
import { agreementId } from './renderer/choices';

type Field = {
  key:string; label:string; kind:string; required:boolean; visible:boolean;
  options?: {id:string; label:string}[];
};
type Form = {title:string; formId:string; platform:string; fields:Field[]};
type Answers = Record<string,string>;
type Question = {label:string; kind:string; required:boolean; options:string[]; answer:string|string[]};
export type Draft = {version:1; url:string; title:string; formId:string; questions:Question[]};
export type DraftFile = {id:string; name:string};
export type DraftApi = {
  open(): Promise<{file:DraftFile; draft:Draft}|null>;
  save(draft:Draft, id?:string): Promise<DraftFile|null>;
};
const choices = new Set(['single','multiple','confirm','select']);
const strings = (v:unknown):v is string[] => Array.isArray(v) && v.every(x=>typeof x==='string');

export function validateDraft(data:unknown):Draft {
  const invalid = new Error('无法识别草稿，请选择由 FormPilot 保存的 JSON 文件。');
  const d = data as Draft;
  if (!d || d.version !== 1 || typeof d.url !== 'string' || !d.url.startsWith('https://') ||
      d.url.length > 2048 || normalizeFormUrl(d.url).platform === 'unknown' ||
      typeof d.title !== 'string' || typeof d.formId !== 'string' || !d.formId ||
      !Array.isArray(d.questions) || !d.questions.length) throw invalid;
  const url = new URL(d.url);
  if (url.username || url.password || url.port) throw invalid;
  const questions = d.questions.map(q=>{
    if (!q || typeof q.label !== 'string' || typeof q.required !== 'boolean' || !strings(q.options)) throw invalid;
    const {label,kind,required,options,answer} = q;
    if (choices.has(kind)) {
      if (!strings(answer) || (kind !== 'multiple' && answer.length>1) ||
          new Set(answer).size !== answer.length || answer.some(a=>!options.includes(a))) throw invalid;
    } else if (!['phone','textarea','text'].includes(kind) || typeof answer !== 'string') throw invalid;
    return {label,kind,required,options,answer};
  });
  return {version:1,url:d.url,title:d.title,formId:d.formId,questions};
}

export function makeDraft(url:string, form:Form, text:Answers, selected:Answers):Draft {
  const questions = form.fields.map(f=>{
    const options = f.options ?? [];
    const ids = (selected[f.key] || '').split('|').filter(Boolean);
    const answer = choices.has(f.kind)
      ? (agreementId(f) ? [] : options.filter(o=>ids.includes(o.id)).map(o=>o.label))
      : text[f.key] || '';
    if (Array.isArray(answer) && answer.some(a=>options.filter(o=>o.label===a).length!==1))
      throw new Error('问卷有同名选项，无法准确保存，请先核对。');
    return {label:f.label,kind:f.kind,required:f.required,options:options.map(o=>o.label),answer};
  });
  return {version:1,url,title:form.title,formId:form.formId,questions};
}

export function restoreDraft(d:Draft, form:Form) {
  if (normalizeFormUrl(d.url).platform!==form.platform || d.formId!==form.formId ||
      d.questions.length!==form.fields.length) return null;
  const text:Answers = {}, selected:Answers = {};
  for (const [i,f] of form.fields.entries()) {
    const q = d.questions[i]!;
    const options = f.options ?? [];
    if (q.label!==f.label || q.kind!==f.kind || q.required!==f.required ||
        q.options.length!==options.length || options.some((o,j)=>q.options[j]!==o.label)) return null;
    if (typeof q.answer==='string') text[f.key]=q.answer;
    else if (!agreementId(f)) {
      const ids:string[]=[];
      for (const label of q.answer) {
        const matches=options.filter(o=>o.label===label);
        if (matches.length!==1) return null;
        ids.push(matches[0]!.id);
      }
      selected[f.key]=ids.join('|');
    }
  }
  return {text,selected};
}
