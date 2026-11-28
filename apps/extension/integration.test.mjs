import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';
import { workerHarness, tick } from './worker-harness.mjs';
const code = await Promise.all(['detector.js','region.js','panel.js','fixtures/chapter.html'].map(p => readFile(new URL(p, import.meta.url),'utf8')));
async function until(check) { for (let i=0;i<50;i++) { if (check()) return; await tick(); } assert.ok(check(), 'Chờ trạng thái kiểm thử không đạt'); }
async function mount(h, tabId = 9, production = false) {
  const window = new Window({ url: 'https://novel.example/chapter' });
  window.Option = function(text,value) { const o=window.document.createElement('option');o.textContent=text;o.value=value;return o; };
  window.setInterval = () => 1; window.clearInterval = () => {};
  window.document.body.innerHTML = code[3]; code.slice(0,3).forEach(source=>window.eval(source));
  const session=h.session(tabId);
  const mounted=window.InkportPanel(session.transport,{production});
  const $=id=>mounted.host.shadowRoot.getElementById(id);
  session.setRegion({valid:true,text:$('source').value,count:6});
  await until(()=>$('model').value && !$('translate').disabled);
  return {window,session,mounted,$};
}
test('actual worker stream reaches mounted panel and unlocks consumer on done', async () => {
  const h=workerHarness(async url=> {
    if(url.endsWith('/models'))return Response.json({models:[{slug:'test',name:'Test'}]});
    if(url.endsWith('/status'))return Response.json({enabled:true});
    const encoded=new TextEncoder().encode('{"type":"delta","text":"Lâm Nguyệt"}\n{"type":"done"}\n');
    return new Response(new ReadableStream({start(c){for(let i=0;i<encoded.length;i+=3)c.enqueue(encoded.slice(i,i+3));c.close();}}));
  });
  const s=await mount(h); s.$('prompt').value='Giữ tên Lâm Nguyệt';s.$('translate').click();
  await until(()=>s.$('notice').textContent.includes('hoàn chỉnh'));
  assert.equal(s.$('output').value,'Lâm Nguyệt');assert.equal(s.$('translate').disabled,false);
  const request=h.calls.find(([url])=>url.endsWith('/translate'));assert.equal(JSON.parse(request[1].body).instructions,'Giữ tên Lâm Nguyệt');s.mounted.close();
});
test('two saved prompts survive reopening and selecting restores exact instructions', async () => {
  const h=workerHarness(),a=await mount(h,1),b=await mount(h,2);
  a.$('series').value='Bộ A';a.$('prompt').value='Tên 林安 là Lâm An';a.$('save').click();
  b.$('series').value='Bộ B';b.$('prompt').value='Chỉ dịch lời truyện';b.$('save').click();
  await until(()=>a.$('notice').textContent.includes('Đã lưu')&&b.$('notice').textContent.includes('Đã lưu'));
  a.mounted.close();b.mounted.close();const c=await mount(h,3);
  await until(()=>c.$('saved').options.length===3);
  c.$('saved').value='Bộ A';c.$('saved').dispatchEvent(new c.window.Event('change'));assert.equal(c.$('prompt').value,'Tên 林安 là Lâm An');
  c.$('saved').value='Bộ B';c.$('saved').dispatchEvent(new c.window.Event('change'));assert.equal(c.$('prompt').value,'Chỉ dịch lời truyện');c.mounted.close();
});
test('storage error does not create optimistic saved entry or claim success', async () => {
  const h=workerHarness(),s=await mount(h);h.failStorage();
  s.$('series').value='Không lưu được';s.$('prompt').value='Bản nháp';s.$('save').click();
  await until(()=>s.$('notice').textContent.includes('storage failed'));
  assert.equal(s.$('saved').options.length,1);assert.equal(s.$('prompt').value,'Bản nháp');s.mounted.close();
});
test('production panel refuses synthetic translate clicks', async () => {
  const h=workerHarness(),s=await mount(h,9,true);s.$('translate').click();await tick();
  assert.ok(!h.calls.some(([url])=>url.endsWith('/translate')));s.mounted.close();
});
