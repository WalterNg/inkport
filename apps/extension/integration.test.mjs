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
  const s=await mount(h); s.$('settings-tab').click();
  s.$('template-name').value='Giữ tên';s.$('template-body').value='Giữ tên Lâm Nguyệt';s.$('template-create').click();
  await until(()=>s.$('saved').value==='Giữ tên');s.$('translation-tab').click();s.$('translate').click();
  await until(()=>s.$('notice').textContent.includes('hoàn chỉnh'));
  assert.equal(s.$('output').value,'Lâm Nguyệt');assert.equal(s.$('translate').disabled,false);
  const request=h.calls.find(([url])=>url.endsWith('/translate'));assert.equal(JSON.parse(request[1].body).instructions,'Giữ tên Lâm Nguyệt');s.mounted.close();
});
test('two saved prompts survive reopening and selecting restores exact instructions', async () => {
  const h=workerHarness(),a=await mount(h,1),b=await mount(h,2);
  a.$('settings-tab').click();a.$('template-name').value='Mẫu A';a.$('template-body').value='Tên 林安 là Lâm An';a.$('template-create').click();
  b.$('settings-tab').click();b.$('template-name').value='Mẫu B';b.$('template-body').value='Chỉ dịch lời truyện';b.$('template-create').click();
  await until(()=>a.$('saved').value==='Mẫu A'&&b.$('saved').value==='Mẫu B');
  a.mounted.close();b.mounted.close();const c=await mount(h,3);
  await until(()=>c.$('saved').options.length===3);
  c.$('saved').value='Mẫu A';c.$('saved').dispatchEvent(new c.window.Event('change'));c.$('translate').click();
  await until(()=>h.calls.filter(([url])=>url.endsWith('/translate')).length===1);
  assert.equal(JSON.parse(h.calls.filter(([url])=>url.endsWith('/translate'))[0][1].body).instructions,'Tên 林安 là Lâm An');
  await until(()=>!c.$('translate').disabled);
  c.$('saved').value='Mẫu B';c.$('saved').dispatchEvent(new c.window.Event('change'));c.$('translate').click();
  await until(()=>h.calls.filter(([url])=>url.endsWith('/translate')).length===2);
  assert.equal(JSON.parse(h.calls.filter(([url])=>url.endsWith('/translate'))[1][1].body).instructions,'Chỉ dịch lời truyện');c.mounted.close();
});
test('storage error does not create optimistic saved entry or claim success', async () => {
  const h=workerHarness(),s=await mount(h);h.failStorage();
  s.$('settings-tab').click();s.$('template-name').value='Không lưu được';s.$('template-body').value='Bản nháp';s.$('template-create').click();
  await until(()=>s.$('template-notice').textContent.includes('storage failed'));
  assert.equal(s.$('saved').options.length,1);assert.equal(s.$('template-body').value,'Bản nháp');s.mounted.close();
});
test('production panel refuses synthetic translate clicks', async () => {
  const h=workerHarness(),s=await mount(h,9,true);s.$('translate').click();await tick();
  assert.ok(!h.calls.some(([url])=>url.endsWith('/translate')));s.mounted.close();
});

test('Cập nhật prompt mẫu lưu bền qua mở lại và không thay mẫu khác', async () => {
  const h = workerHarness(); h.storage.prompts = { 'Mẫu A': 'A ban đầu', 'Mẫu B': 'B giữ nguyên' };
  const a = await mount(h, 21); await until(() => a.$('template-list').options.length === 4);
  a.$('settings-tab').click(); a.$('template-list').value = 'Mẫu A'; a.$('template-list').dispatchEvent(new a.window.Event('change'));
  a.$('template-body').value = 'A đã cập nhật\nGiữ tên riêng.'; a.$('template-create').click();
  await until(() => h.storage.prompts['Mẫu A'] === 'A đã cập nhật\nGiữ tên riêng.' && !a.$('template-create').disabled);
  assert.equal(h.storage.prompts['Mẫu B'], 'B giữ nguyên'); a.mounted.close();
  const b = await mount(h, 22); await until(() => b.$('saved').options.length === 3);
  b.$('saved').value = 'Mẫu A'; b.$('saved').dispatchEvent(new b.window.Event('change')); b.$('translate').click();
  await until(() => h.calls.some(([url]) => url.endsWith('/translate')));
  const request = h.calls.find(([url]) => url.endsWith('/translate'));
  assert.equal(JSON.parse(request[1].body).instructions, 'A đã cập nhật\nGiữ tên riêng.');
  b.$('settings-tab').click(); b.$('template-list').value = 'Mẫu B'; b.$('template-list').dispatchEvent(new b.window.Event('change'));
  assert.equal(b.$('template-body').value, 'B giữ nguyên'); b.mounted.close();
});


test('Sửa prompt mặc định lưu qua worker và mở lại không trùng lựa chọn', async () => {
  const h = workerHarness(), a = await mount(h, 31);
  a.$('settings-tab').click();
  assert.equal(a.$('template-list').value, 'Dịch tiếng Việt');
  a.$('template-body').value = 'Nội dung mặc định đã sửa\nGiữ nguyên format.'; a.$('template-create').click();
  await until(() => h.storage.prompts?.['Dịch tiếng Việt'] === a.$('template-body').value && !a.$('template-create').disabled);
  a.mounted.close();
  const b = await mount(h, 32);
  await until(() => b.$('prompt-tooltip-body').textContent === h.storage.prompts['Dịch tiếng Việt']);
  assert.equal(b.$('saved').options.length, 1);
  b.$('settings-tab').click(); assert.equal(b.$('template-body').value, h.storage.prompts['Dịch tiếng Việt']);
  b.$('translation-tab').click(); b.$('translate').click();
  await until(() => h.calls.some(([url]) => url.endsWith('/translate')));
  assert.equal(JSON.parse(h.calls.find(([url]) => url.endsWith('/translate'))[1].body).instructions, h.storage.prompts['Dịch tiếng Việt']);
  b.mounted.close();
});
