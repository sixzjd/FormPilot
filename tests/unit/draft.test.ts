import { describe, expect, it } from 'vitest';
import { makeDraft, restoreDraft, validateDraft } from '../../apps/desktop/src/draft';

const url='https://www.wjx.cn/vm/Test.aspx';
const base={visible:true,required:true};
const form:Parameters<typeof makeDraft>[1]={platform:'wjx',formId:'Test',title:'报名',fields:[
  {...base,key:'a',label:'昵称',kind:'text'},
  {...base,key:'b',label:'活动',kind:'multiple',options:[{id:'x',label:'甲'},{id:'y',label:'乙'}]},
  {...base,key:'c',label:'协议',kind:'confirm',options:[{id:'ok',label:'我已阅读并同意协议'}]},
  {...base,key:'d',label:'备注',kind:'textarea'},
]};
const draft=makeDraft(url,form,{a:'测试'},{b:'x|y',c:'ok'});
describe('local drafts',()=>{
  it('restores partial answers using live keys, without permissions or agreement',()=>{
    const parsed=validateDraft({...JSON.parse(JSON.stringify(draft)),autoSubmit:true,cookies:'secret'});
    expect(parsed).toEqual(draft);
    expect(parsed.questions.map(q=>q.answer)).toEqual(['测试',['甲','乙'],[],'']);
    const live=structuredClone(form);
    live.fields[0]!.key='renamed';
    live.fields[1]!.options![0]!.id='new';
    parsed.questions[2]!.answer=['我已阅读并同意协议'];
    expect(restoreDraft(parsed,live)).toEqual({text:{renamed:'测试',d:''},selected:{b:'new|y'}});
  });
  it('does not restore across forms, reordered questions or changed choices',()=>{
    expect(restoreDraft(draft,{...form,formId:'other'})).toBeNull();
    expect(restoreDraft(draft,{...form,fields:[...form.fields].reverse()})).toBeNull();
    const changed=structuredClone(form);
    changed.fields[1]!.options!.reverse();
    expect(restoreDraft(draft,changed)).toBeNull();
  });
  it('rejects non-form links and malformed answers',()=>{
    for(const bad of ['file:///tmp/a','https://example.com/','https://user:pass@docs.qq.com/form/page/a'])
      expect(()=>validateDraft({...draft,url:bad})).toThrow();
    expect(()=>validateDraft({...draft,version:2})).toThrow();
    expect(()=>validateDraft({...draft,questions:[{...draft.questions[1],answer:['不存在']}]})).toThrow();
  });
});
