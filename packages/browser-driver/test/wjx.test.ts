import {expect, it} from 'vitest';
import {chromium} from 'playwright-core';
import {normalizeFormUrl, type FormPlan} from '@gah/core';
import {DedicatedFormPage, findDedicatedBrowser} from '../src/index.js';

it('recognises WJX response links without accepting arbitrary pages or lookalikes', () => {
  for (const path of ['www.wjx.cn/vm/Ab9', 'wjx.cn/vj/Ab9', 'www.wjx.top/m/Ab9', 'www.wjx.com/jq/Ab9']) {
    expect(normalizeFormUrl('https://' + path + '.aspx?source=test#abc')).toMatchObject({platform:'wjx',formId:'Ab9'});
  }
  for (const path of ['www.wjx.cn.example.com/vm/a','www.wjx.cn/admin/a','www.wjx.cn/wjx/join/complete']) {
    expect(normalizeFormUrl('https://' + path + '.aspx').platform).toBe('unknown');
  }
});

const exe = findDedicatedBrowser();
it.skipIf(!exe)('reads, fills and verifies WJX controls offline, stops on unsupported fields and recognises completion', async () => {
  const browser = await chromium.launch({executablePath:exe, headless:true});
  try {
    const page = await browser.newPage();
    const field = (topic:number, type:number, label:string, html:string) =>
      `<div class="field" req="1" topic="${topic}" type="${type}"><div class="field-label"><span>*</span><div class="topichtml">${label}</div></div>${html}</div>`;
    const option = (kind:string, label:string) =>
      `<div class="ui-${kind}"><span><input type="${kind}" style="display:none"><a class="${kind==='radio'?'jqradio':'jqcheck'}" onclick="this.previousElementSibling.checked=true"></a></span><div class="label">${label}</div></div>`;
    const html = field(1,1,'手机号','<input type="tel">') + field(3,3,'时间',option('radio','上午') + option('radio','下午'))
      + field(5,4,'项目',option('checkbox','甲') + option('checkbox','乙'))
      + field(6,7,'场次','<select><option value="-2">请选择</option><option>第一场</option></select>')
      + '<div id="ctlNext" onclick="history.pushState(null,\'\',\'/wjx/join/complete.aspx\');document.body.innerText=\'答卷已经提交\'">提 交</div>';
    await page.route('**/*',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:html}));
    await page.goto('https://www.wjx.cn/vm/TestId.aspx');
    const driver = new DedicatedFormPage({current:async()=>page});
    const read=()=>driver.snapshot({} as FormPlan);
    const snap=await read();
    expect(snap).toMatchObject({platform:'wjx', formId:'TestId',collection:'open',canSubmit:true});
    expect(snap.fields.map(f=>f.kind)).toEqual(['phone','single','multiple','select']);
    expect(snap.fields[3]?.options).toEqual([{label:'第一场',id:'o1',enabled:true,selected:false}]);
    await driver.fill([{questionKey:'q1',kind:'phone',label:'手机号',value:'13800000000'}]);
    await driver.setOption('q3','o1');
    await driver.setOption('q5','o0');
    await driver.setOption('q6','o1');
    const filled=await read();
    expect(filled.fields[0]?.value).toBe('13800000000');
    expect(filled.fields.flatMap(f=>f.options?.filter(o=>o.selected).map(o=>o.label)??[])).toEqual(['下午','甲','第一场']);
    await page.evaluate(markup=>document.body.insertAdjacentHTML('afterbegin',markup),field(2,6,'矩阵','<input>'));
    expect(await read()).toMatchObject({canSubmit:false,collection:'unknown'});
    await expect(driver.clickSubmit()).rejects.toThrow('暂不支持');
    await page.evaluate(()=>document.querySelector('[topic="2"]')?.remove());
    await driver.clickSubmit();
    expect(await read()).toMatchObject({platform:'wjx',collection:'submitted'});
  } finally { await browser.close(); }
});
