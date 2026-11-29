import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';
import { validateTranslation } from '../../packages/backend/extension-bridge.mjs';
import { workerHarness, tick } from './worker-harness.mjs';
const source = {};
for (const name of ['detector.js','paragraphs.js','overlay.js','region.js','content.js','panel.js','frame.js','fixtures/chapter.html']) source[name] = await readFile(new URL(name, import.meta.url),'utf8');
async function until(check) { for(let i=0;i<60;i++){if(check())return;await new Promise(resolve=>setTimeout(resolve,10));} assert.ok(check(),'Frame không đạt trạng thái mong đợi'); }
function runtime(h, sender) {
  return { getURL: h.chrome.runtime.getURL, connect({name}) {
    let receive=()=>{};
    const server=h.port(name,sender,event=>queueMicrotask(()=>receive(event)));
    return { postMessage:event=>server.send(event), disconnect:()=>server.close(), onMessage:{addListener:fn=>receive=fn}, onDisconnect:{addListener() {}} };
  } };
}
test('production content mounts only extension-origin frame, static highlight, and closes cleanly', async t => {
  const h=workerHarness();
  const page=new Window({url:'https://novel.example/chapter',settings:{disableIframePageLoading:true}});
  t.after(()=>page.happyDOM.abort());
  page.document.body.innerHTML=source['fixtures/chapter.html'];page.setInterval=()=>1;page.clearInterval=()=>{};
  const highlights=new Map();Object.defineProperty(page.CSS,'highlights',{value:highlights});page.Highlight=class{};
  page.chrome={runtime:runtime(h,{id:h.id,tab:{id:9},frameId:0,url:'https://novel.example/chapter'})};
  ['detector.js','paragraphs.js','overlay.js','region.js','content.js'].forEach(name=>page.eval(source[name]));
  await until(()=>page.document.querySelector('iframe[data-inkport]'));
  const frame=page.document.querySelector('iframe[data-inkport]');
  assert.equal(frame.src,h.chrome.runtime.getURL('panel.html'));assert.equal(page.document.querySelectorAll('textarea').length,0);
  assert.equal(page.document.querySelectorAll('style[data-inkport]').length,0);
  assert.equal(page.document.querySelectorAll('[data-inkport="mark"]').length,2);
  page.__inkportClose();assert.equal(page.document.querySelectorAll('[data-inkport]').length,0);assert.equal(highlights.size,0);
  await page.happyDOM.abort();
});
test('production frame handshake validates actual page region and returns translation to isolated UI', async t => {
  const h=workerHarness(async url=>url.endsWith('/models')?Response.json({models:[{slug:'test',name:'Test'}]}):url.endsWith('/status')?Response.json({enabled:true}):new Response('{"type":"delta","text":"Bản dịch trong iframe"}\n{"type":"done"}\n'));
  const page=new Window({url:'https://novel.example/chapter',settings:{disableIframePageLoading:true}});
  t.after(()=>page.happyDOM.abort());
  page.document.body.innerHTML=source['fixtures/chapter.html'];page.setInterval=()=>1;page.clearInterval=()=>{};
  page.chrome={runtime:runtime(h,{id:h.id,tab:{id:9},frameId:0,url:'https://novel.example/chapter'})};
  ['detector.js','paragraphs.js','overlay.js','region.js','content.js'].forEach(name=>page.eval(source[name]));
  await until(()=>page.document.querySelector('iframe[data-inkport]'));
  const ui=new Window({url:h.chrome.runtime.getURL('panel.html')});ui.setInterval=()=>1;ui.clearInterval=()=>{};
  t.after(()=>ui.happyDOM.abort());
  ui.Option=function(text,value){const o=ui.document.createElement('option');o.textContent=text;o.value=value;return o;};
  ui.chrome={runtime:runtime(h,{id:h.id,tab:{id:9},frameId:1,url:h.chrome.runtime.getURL('panel.html')})};
  ui.eval(source['panel.js']);ui.eval(source['frame.js']);
  const $=id=>ui.document.querySelector('[data-inkport="panel"]').shadowRoot.getElementById(id);
  await until(()=>$('source').value&& !$('translate').disabled);
  assert.match($('source').value,/林月/);
  // Thay DOM trang thật rồi chờ region → worker → iframe tự cập nhật.
  const paragraph=page.document.querySelector('#chapter p');
  const font=page.document.createElement('font');font.textContent='Nội dung sau Google Dịch. '.repeat(30);paragraph.replaceChildren(font);
  await until(()=>$('source').value==='');
  assert.equal($('translate').disabled,true);
  await until(()=>$('source').value.includes(font.textContent.trim())&&!$('translate').disabled);
  assert.ok(!h.calls.some(([url])=>url.endsWith('/translate')));
  const reviewed=$('source').value;
  $('translate').click();await tick();assert.ok(!h.calls.some(([url])=>url.endsWith('/translate')));
  // Gọi handler với event tin cậy mô phỏng; Chrome tạo thuộc tính này cho thao tác thật.
  $('translate').onclick({isTrusted:true});await until(()=>$('notice').textContent.includes('hoàn chỉnh'));
  assert.equal($('output').value,'Bản dịch trong iframe');
  const sent=JSON.parse(h.calls.find(([url])=>url.endsWith('/translate'))[1].body);assert.equal(sent.text,reviewed);
  ui.__inkportClose();await until(()=>page.document.querySelectorAll('[data-inkport]').length===0);
  await page.happyDOM.abort();await ui.happyDOM.abort();
});

test('production page→worker→iframe pauses repeatedly, preserves overlay identity, retries remaining payload and finishes without extra inference', async t => {
  const streams=[];
  const h=workerHarness(async (url, options)=> {
    if(url.endsWith('/models')) return Response.json({models:[{slug:'test',name:'Test'}]});
    if(url.endsWith('/status')) return Response.json({enabled:true});
    const input=JSON.parse(options.body); assert.doesNotThrow(()=>validateTranslation(input)); let controller;
    const body=new ReadableStream({start(value){controller=value}});
    const push=event=>controller.enqueue(new TextEncoder().encode(JSON.stringify(event)+'\n'));
    streams.push({input,push,signal:options.signal,close:()=>controller.close()}); return new Response(body);
  });
  const page=new Window({url:'https://novel.example/chapter',settings:{disableIframePageLoading:true}});
  page.document.body.innerHTML=source['fixtures/chapter.html']; page.setInterval=()=>1;page.clearInterval=()=>{};
  page.chrome={runtime:runtime(h,{id:h.id,tab:{id:9},frameId:0,url:'https://novel.example/chapter'})};
  ['detector.js','paragraphs.js','overlay.js','region.js','content.js'].forEach(name=>page.eval(source[name]));
  await until(()=>page.document.querySelector('iframe[data-inkport]'));
  const ui=new Window({url:h.chrome.runtime.getURL('panel.html')}); ui.setInterval=()=>1;ui.clearInterval=()=>{};
  t.after(async()=>{page.__inkportClose?.();await page.happyDOM.abort();await ui.happyDOM.abort()});
  ui.Option=function(text,value){const option=ui.document.createElement('option');option.textContent=text;option.value=value;return option};
  ui.chrome={runtime:runtime(h,{id:h.id,tab:{id:9},frameId:1,url:h.chrome.runtime.getURL('panel.html')})}; ui.eval(source['panel.js']);ui.eval(source['frame.js']);
  const $=id=>ui.document.querySelector('[data-inkport=panel]').shadowRoot.getElementById(id);
  await until(()=>!$('translate').disabled); $('reading-mode').value='overlay';$('reading-mode').onchange();
  const translate=()=> $('translate').onclick({isTrusted:true});
  translate(); await until(()=>streams.length===1);
  const record=(stream,index)=>({...stream.input.paragraphs[index],runs:stream.input.paragraphs[index].runs.map(run=>({...run,text:run.text.trim()?'Translated '+run.text:run.text}))});
  const first=record(streams[0],0), raw=JSON.stringify(first);
  streams[0].push({type:'delta',text:raw.slice(0,8)}); await tick(); assert.equal(page.document.querySelectorAll('[data-inkport=overlay]').length,0);
  streams[0].push({type:'delta',text:raw.slice(8)+'\n'});
  await until(()=>page.document.querySelector('[data-inkport=overlay]'));
  assert.equal($('output').value,first.runs.map(run=>run.text).join('')); assert.equal(page.document.querySelector('[data-inkport=overlay]').textContent,$('output').value); assert.equal($('cancel').disabled,false);
  streams[0].push({type:'delta',text:JSON.stringify(record(streams[0],1))+'\n'+JSON.stringify(record(streams[0],2)).slice(0,12)});
  await until(()=>page.document.querySelectorAll('[data-inkport=overlay]').length===2);
  const originals=[...page.document.querySelectorAll('[data-inkport=overlay]')], spacers=[...page.document.querySelectorAll('[data-inkport=spacer]')], draft=$('output').value;
  $('cancel').click(); assert.equal($('quick-translate').textContent,'Đang dừng…'); assert.equal($('quick-translate').disabled,true);
  translate(); assert.equal(streams.length,1);
  await until(()=>$('quick-translate').textContent==='Dịch tiếp');
  assert.equal($('output').value,draft); assert.equal($('saved').disabled,true);assert.equal($('model').disabled,true);
  translate();await until(()=>streams.length===2);
  assert.equal(streams[1].input.paragraphs.length,streams[0].input.paragraphs.length-2);
  assert.equal(streams[1].input.paragraphs[0].id,'p1');
  assert.equal(streams[1].input.paragraphs[0].runs[0].text,streams[0].input.paragraphs[2].runs[0].text);
  assert.equal(page.document.querySelectorAll('[data-inkport=overlay]')[0],originals[0]);
  assert.equal(page.document.querySelectorAll('[data-inkport=overlay]')[1],originals[1]);
  assert.equal(page.document.querySelectorAll('[data-inkport=spacer]')[0],spacers[0]);
  $('overlay-original').click(); await until(()=>originals[0].hidden);assert.equal(spacers[0].hidden,true);
  $('overlay-original').click(); await until(()=>!originals[0].hidden);assert.equal(spacers[0].hidden,false);
  streams[1].push({type:'delta',text:JSON.stringify(record(streams[1],0))+'\n'});
  await until(()=>page.document.querySelectorAll('[data-inkport=overlay]').length===3);
  streams[1].push({type:'delta',text:'{invalid}\n'});
  await until(()=>$('quick-translate').textContent==='Dịch tiếp');
  const afterError=$('output').value; assert.ok(afterError.startsWith(draft)); assert.equal(streams.length,2);
  translate();await until(()=>streams.length===3);
  for(let i=0;i<streams[2].input.paragraphs.length;i++) streams[2].push({type:'delta',text:JSON.stringify(record(streams[2],i))+'\n'});
  await until(()=>page.document.querySelectorAll('[data-inkport=overlay]').length===streams[0].input.paragraphs.length);
  const complete=$('output').value; $('cancel').click(); await until(()=>$('quick-translate').textContent==='Dịch tiếp');
  translate(); await until(()=>$('quick-translate').textContent==='Đã dịch xong');
  assert.equal(streams.length,3); assert.equal($('output').value,complete); assert.equal($('quick-translate').disabled,true);
  translate(); await tick(); assert.equal(streams.length,3);
  assert.equal(page.document.querySelectorAll('[data-inkport=overlay]')[0],originals[0]);
  assert.ok(!$('output').value.includes('"runs"'));
  // Cùng chữ nhưng node nguồn mới phải hủy phiên đang chạy qua observer thật.
  $('mode-text').click(); await until(()=>page.document.querySelectorAll('[data-inkport=overlay],[data-inkport=spacer]').length===0);
  assert.equal($('output').value,''); assert.equal($('notice').textContent,''); assert.equal($('translation-progress-wrap').hidden,true);
  $('mode-overlay').click();translate();await until(()=>streams.length===4);
  streams[3].push({type:'delta',text:JSON.stringify(record(streams[3],0))+'\n'});
  await until(()=>page.document.querySelectorAll('[data-inkport=overlay]').length===1);
  const beforeReplacement=$('output').value, sourceBefore=$('source').value;
  const chapter=page.document.querySelector('#chapter'), replacement=chapter.cloneNode(true);
  replacement.querySelectorAll('[data-inkport]').forEach(node=>node.remove());chapter.replaceWith(replacement);
  await until(()=>streams[3].signal.aborted);await until(()=>$('quick-translate').textContent==='Dịch');
  assert.throws(()=>streams[3].push({type:'delta',text:JSON.stringify(record(streams[3],1))+'\n'}));
  await until(()=>!$('quick-translate').disabled);assert.equal($('source').value,sourceBefore);
  assert.equal($('output').value,beforeReplacement);assert.equal(page.document.querySelectorAll('[data-inkport=overlay]').length,0);
  assert.equal($('translation-progress-wrap').hidden,true);assert.equal(streams.length,4);
  ui.__inkportClose(); await until(()=>page.document.querySelectorAll('[data-inkport]').length===0);
});

test('production native boundary route requires trusted capture, refreshes preview and aborts without inference restart', async t=>{
  let upstream;
  const h=workerHarness(async(url,options)=>{
    if(url.endsWith('/models'))return Response.json({models:[{slug:'test',name:'Test'}]});
    if(url.endsWith('/status'))return Response.json({enabled:true});
    upstream=options.signal;return new Response(new ReadableStream({start(){}}));
  });
  const page=new Window({url:'https://novel.example/chapter',settings:{disableIframePageLoading:true}});
  page.document.body.innerHTML=source['fixtures/chapter.html'];page.setInterval=()=>1;page.clearInterval=()=>{};
  page.chrome={runtime:runtime(h,{id:h.id,tab:{id:9},frameId:0,url:'https://novel.example/chapter'})};
  let capture, invalidate;const windowAdd=page.addEventListener.bind(page);
  page.addEventListener=(type,fn,...rest)=>{if(type==='pointerdown')invalidate=fn;return windowAdd(type,fn,...rest)};
  const add=page.document.addEventListener.bind(page.document);
  page.document.addEventListener=(type,fn,...rest)=>{if(type==='contextmenu')capture=fn;return add(type,fn,...rest)};
  ['detector.js','paragraphs.js','overlay.js','region.js','content.js'].forEach(name=>page.eval(source[name]));
  await until(()=>page.document.querySelector('iframe[data-inkport]'));
  const ui=new Window({url:h.chrome.runtime.getURL('panel.html')});ui.setInterval=()=>1;ui.clearInterval=()=>{};
  t.after(async()=>{page.__inkportClose?.();await page.happyDOM.abort();await ui.happyDOM.abort()});
  ui.Option=function(text,value){const option=ui.document.createElement('option');option.textContent=text;option.value=value;return option};
  ui.chrome={runtime:runtime(h,{id:h.id,tab:{id:9},frameId:1,url:h.chrome.runtime.getURL('panel.html')})};ui.eval(source['panel.js']);ui.eval(source['frame.js']);
  const $=id=>ui.document.querySelector('[data-inkport=panel]').shadowRoot.getElementById(id);
  await until(()=>!$('translate').disabled);
  const p=page.document.querySelectorAll('#chapter p')[2];p.textContent='alpha beta gamma delta';
  await until(()=>$('source').value.includes(p.textContent)&&!$('translate').disabled);
  const node=p.firstChild;let offset=7;
  page.document.caretPositionFromPoint=()=>({offsetNode:node,offset});
  page.Range.prototype.getClientRects=function(){return this.startContainer===node&&this.startOffset===offset&&this.endOffset===offset+1?[{left:10,right:20,top:10,bottom:20}]:[]};
  const click=kind=>h.handlers.contextClick({menuItemId:'inkport-boundary-'+kind,frameId:0,pageUrl:page.location.href},{id:9,url:page.location.href});
  const target=()=>capture({target:p,clientX:15,clientY:15,isTrusted:true,composedPath:()=>[p]});
  const before=$('source').value;
  const synthetic=new page.MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:15,clientY:15});p.dispatchEvent(synthetic);
  assert.equal(synthetic.defaultPrevented,false);click('start');await tick();assert.equal($('source').value,before);
  target();invalidate({type:'pointerdown',isTrusted:true});click('start');await tick();assert.equal($('source').value,before);
  for (const [element,type] of [[p.parentElement,'scroll'],[page.document,'scroll'],[page,'resize']]) {
    target();element.dispatchEvent(new page.Event(type));click('start');await tick();assert.equal($('source').value,before,type);
  }
  $('reading-mode').value='overlay';$('reading-mode').onchange();$('translate').onclick({isTrusted:true});await until(()=>upstream);
  target();assert.equal($('source').value,before);click('start');
  await until(()=>upstream.aborted);await until(()=>$('source').value.startsWith('beta gamma delta'));
  assert.equal(h.calls.filter(([url])=>url.endsWith('/translate')).length,1);
  assert.equal($('quick-translate').textContent,'Dịch');assert.equal(page.document.querySelectorAll('[data-inkport=overlay]').length,0);
  offset=1;target();const selected=$('source').value;click('end');await until(()=>$('notice').textContent.includes('Mốc đầu phải trước'));
  assert.equal($('source').value,selected);assert.equal($('notice').classList.contains('error'),true);
  // A same-document URL change gets a fresh target and still reaches the UI.
  page.history.pushState(null,'','#next');offset=13;target();click('end');await until(()=>$('source').value==='beta gamma');
  assert.ok(!$('notice').textContent.includes('Mốc đầu phải trước'));
  assert.equal($('notice').classList.contains('error'),false);
  // Fresh native captures on badges must work repeatedly after each update.
  page.document.elementFromPoint=()=>p;
  for (const [kind,at,expected] of [['end',7,'beta'],['end',13,'beta gamma'],['start',1,'alpha beta gamma']]) {
    offset=at;const badge=page.document.querySelector(`[data-boundary=${kind}]`);
    invalidate({type:'pointerdown',isTrusted:true});
    capture({target:badge,clientX:15,clientY:15,isTrusted:true,composedPath:()=>[badge,page.document.documentElement]});
    click(kind);await until(()=>$('source').value===expected);
  }
  assert.equal(h.calls.filter(([url])=>url.endsWith('/translate')).length,1);
});
