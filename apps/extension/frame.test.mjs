import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';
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

test('production overlay streams complete page paragraphs and clean iframe output; cancel ignores late packets and close cleans', async t => {
  const streams=[];
  const h=workerHarness(async (url, options)=> {
    if(url.endsWith('/models')) return Response.json({models:[{slug:'test',name:'Test'}]});
    if(url.endsWith('/status')) return Response.json({enabled:true});
    const input=JSON.parse(options.body); let controller;
    const body=new ReadableStream({start(value){controller=value}});
    const push=event=>controller.enqueue(new TextEncoder().encode(JSON.stringify(event)+'\n'));
    streams.push({input,push,close:()=>controller.close()}); return new Response(body);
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
  for(let i=1;i<streams[0].input.paragraphs.length;i++) streams[0].push({type:'delta',text:JSON.stringify(record(streams[0],i))+'\n'});
  streams[0].push({type:'done'});streams[0].close(); await until(()=>$('cancel').disabled); assert.match($('notice').textContent,/hoàn chỉnh/); assert.ok(!$('output').value.includes('"runs"'));
  translate();await until(()=>streams.length===2); streams[1].push({type:'delta',text:JSON.stringify(record(streams[1],0))+'\n'}); await until(()=>page.document.querySelectorAll('[data-inkport=overlay]').length===1);
  const draft=$('output').value; $('cancel').click(); streams[1].push({type:'delta',text:JSON.stringify(record(streams[1],1))+'\n'}); streams[1].push({type:'done'});streams[1].close();
  await until(()=>$('cancel').disabled); assert.equal($('output').value,draft); assert.equal(page.document.querySelectorAll('[data-inkport=overlay]').length,1); assert.equal($('notice').textContent,'Đã hủy. Bản nháp được giữ.'); assert.equal($('notice').className,'notice warning');
  ui.__inkportClose(); await until(()=>page.document.querySelectorAll('[data-inkport]').length===0);
});
