import test from 'node:test';
import assert from 'node:assert/strict';
import { workerHarness, tick } from './worker-harness.mjs';
const input = { text: 'test', instructions: 'translate', model: 'test' };
test('rejects foreign/page/subframe UI senders; content ports cannot request inference', async () => {
  const h = workerHarness();
  for (const sender of [{ id: 'foreign', frameId: 0, tab: { id: 9 }, url: 'https://x.test' }, { id: h.id, frameId: 2, tab: { id: 9 }, url: 'https://x.test' }, { id: h.id, frameId: 0, tab: { id: 9 }, url: 'file:///tmp/x' }]) assert.equal(h.port('inkport-page', sender).rejected, true);
  const s = h.session();
  assert.equal(h.port('inkport-ui', { id: h.id, frameId: 2, tab: { id: 9 }, url: 'https://novel.example/panel.html' }).rejected, true);
  assert.equal(h.port('inkport-ui', { id: h.id, frameId: 0, tab: { id: 9 }, url: h.chrome.runtime.getURL('panel.html') }).rejected, true);
  assert.equal(h.port('inkport-ui', { id: h.id, frameId: 2, tab: { id: 9 }, url: h.chrome.runtime.getURL('panel.html'), origin: 'null' }).rejected, true);
  await s.page.send({ type: 'translate', input }); assert.equal(h.calls.length, 0);
  s.ui.close();
});
test('only options can pair, including options in a tab; keys never cross content/UI ports', async () => {
  const h = workerHarness(async () => Response.json({ key: 'new-secret' })); let result;
  assert.equal(h.handlers.message({ type: 'pair', code: 'x' }, { id: h.id, tab: { id: 9 }, url: 'https://novel.example' }, r => result = r), undefined);
  assert.equal(h.calls.length, 0);
  assert.equal(h.handlers.message({ type: 'pair', code: 'code' }, { id: h.id, tab: { id: 10 }, url: h.chrome.runtime.getURL('options.html') }, r => result = r), true);
  await tick(); await tick(); assert.equal(result.ok, true); assert.equal(h.storage.pairingKey, 'new-secret');
  assert.equal(h.writes[0].accessLevel, 'TRUSTED_CONTEXTS');
  const s = h.session(); await s.ui.send({ type: 'key' }); await s.page.send({ type: 'key' });
  assert.ok(!JSON.stringify([...s.page.events, ...s.ui.events]).includes('new-secret')); s.ui.close();
});
test('fixed endpoint, ID and bearer; successful stream forwards delta/done with request identity', async () => {
  const h = workerHarness(async () => new Response('{"type":"delta","text":"bản dịch"}\n{"type":"done"}\n'));
  const s = h.session();
  await s.ui.send({ type: 'translate', requestId: '42', input, url: 'https://attacker.example' });
  assert.equal(h.calls[0][0], 'http://127.0.0.1:1455/extension/translate');
  assert.equal(h.calls[0][1].headers.Authorization, 'Bearer secret-key');
  assert.equal(h.calls[0][1].headers['X-Inkport-Extension-Id'], h.id);
  assert.deepEqual(s.ui.events.map(e => e.type), ['delta', 'done']);
  assert.equal(s.ui.events.at(-1).requestId, '42'); assert.ok(!JSON.stringify(s.ui.events).includes('secret-key')); s.ui.close();
});
test('stale region cannot be translated; second request does not detach cancellation owner', async () => {
  let signal;
  const h = workerHarness(async (_url, init) => { signal = init.signal; return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(Error('abort'), { name: 'AbortError' })))); });
  const s = h.session(); s.setRegion({ valid: false, text: 'test' });
  await s.ui.send({ type: 'translate', requestId: 'bad', input }); assert.equal(h.calls.length, 0);
  s.setRegion({ valid: true, text: 'test' });
  const running = s.ui.send({ type: 'translate', requestId: 'first', input }); await tick();
  await s.ui.send({ type: 'translate', requestId: 'second', input });
  await s.ui.send({ type: 'cancel' }); await running;
  assert.equal(signal.aborted, true); assert.equal(s.ui.events.at(-1).operation, 'translate');
  assert.equal(s.ui.events.at(-1).requestId, 'first'); s.ui.close();
});
test('disconnect aborts upstream; incomplete streams never emit done', async () => {
  let signal;
  const h = workerHarness(async (_url, init) => { signal = init.signal; return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(Error('abort'), { name: 'AbortError' })))); });
  const s = h.session(); const running = s.ui.send({ type: 'translate', requestId: '1', input }); await tick(); s.ui.close(); await running;
  assert.equal(signal.aborted, true);
  const next = workerHarness(async () => new Response('{"type":"delta","text":"partial"}\n'));
  const n = next.session(); await n.ui.send({ type: 'translate', requestId: '2', input });
  assert.equal(n.ui.events.at(-1).type, 'error'); assert.ok(!n.ui.events.some(e => e.type === 'done')); n.ui.close();
});
test('concurrent prompt saves are durable and storage errors are returned with operation', async () => {
  const h = workerHarness(), a = h.session(1), b = h.session(2);
  await Promise.all([a.ui.send({ type: 'promptSave', requestId: 'a', name: 'Bộ A', prompt: 'Prompt A' }), b.ui.send({ type: 'promptSave', requestId: 'b', name: 'Bộ B', prompt: 'Prompt B' })]);
  assert.deepEqual(h.storage.prompts, { 'Bộ A': 'Prompt A', 'Bộ B': 'Prompt B' });
  h.failStorage(); await a.ui.send({ type: 'promptSave', requestId: 'c', name: 'C', prompt: 'failed' });
  assert.equal(a.ui.events.at(-1).type, 'error'); assert.equal(a.ui.events.at(-1).operation, 'promptSave');
  assert.equal(h.storage.prompts.C, undefined); a.ui.close(); b.ui.close();
});

const overlayParagraphs = ['nguồn một','nguồn hai','nguồn ba'].map((text,i)=>({id:`p${i+1}`,runs:[{text,marks:[]}]}));
const overlayInput = {text: 'nguồn một\n\nnguồn hai\n\nnguồn ba', instructions:'dịch', model:'test', mode:'overlay'};
const regionForOverlay = revision => ({valid:true,revision,text:overlayInput.text,count:3,paragraphs:overlayParagraphs});
test('pause before validation resolves retains session intent and resumes from first verified paragraph', async () => {
  const h=workerHarness(async()=>new Response('{"type":"error","message":"network failure"}\n'));
  const s=h.session(); s.setRegion(regionForOverlay(1));
  const running=s.ui.send({type:'translate',requestId:'first',input:overlayInput});
  await s.ui.send({type:'cancel'}); await running;
  assert.equal(h.calls.length,0);
  await s.ui.send({type:'translate',requestId:'resume',resume:true,input:overlayInput});
  assert.equal(h.calls.length,1); assert.equal(JSON.parse(h.calls[0][1].body).paragraphs.length,3);
  assert.equal(s.ui.events.at(-1).requestId,'resume');s.ui.close();
});
test('resume rejects changed prompt/model and verified metadata without inferring or trusting UI offsets', async () => {
  for(const change of ['instructions','model','metadata']) {
    const h=workerHarness(async()=>new Response(JSON.stringify({type:'delta',text:JSON.stringify({...overlayParagraphs[0],runs:[{text:'dịch một',marks:[]}]})+'\n'})+'\n'));
    const s=h.session();s.setRegion(regionForOverlay(1));
    await s.ui.send({type:'translate',requestId:'first',input:overlayInput});
    const changed={...overlayInput};
    if(change==='metadata') s.setRegion({...regionForOverlay(1),paragraphs:overlayParagraphs.map((p,i)=>i===1?{...p,runs:[{text:'nguồn hai',marks:['bold']}]}:p)});
    else changed[change]='changed';
    await s.ui.send({type:'translate',requestId:'resume',resume:true,offset:999,input:{...changed,paragraphs:[],count:999}});
    assert.equal(h.calls.length,1,change);assert.equal(s.ui.events.at(-1).code,'SESSION_INVALID');
    assert.equal(s.page.events.at(-1).type,'overlayClear');s.ui.close();
  }
});
test('source identity and overlayClear discard paused checkpoint; a later explicit translation starts from paragraph one', async()=>{
  for(const reset of ['revision','overlayClear','invalid']) {
    const h=workerHarness(async()=>new Response(JSON.stringify({type:'delta',text:JSON.stringify({...overlayParagraphs[0],runs:[{text:'dịch một',marks:[]}]})+'\n'})+'\n'));
    const s=h.session();s.setRegion(regionForOverlay(1));
    await s.ui.send({type:'translate',requestId:'first',input:overlayInput});
    if(reset==='overlayClear') await s.ui.send({type:'overlayClear'});
    else {s.setRegion({...regionForOverlay(2),valid:reset!=='invalid'});s.setRegion(regionForOverlay(2));}
    await s.ui.send({type:'translate',requestId:'new',input:overlayInput});
    assert.equal(JSON.parse(h.calls[1][1].body).paragraphs.length,3,reset);s.ui.close();
  }
});

test('network interruption retains verified checkpoint; manual retry excludes it and close/reopen starts fresh',async()=>{
  const h=workerHarness(async (_url,options)=>{
    const payload=JSON.parse(options.body);
    const first={...payload.paragraphs[0],runs:[{text:'đã dịch',marks:[]}]};
    return new Response(JSON.stringify({type:'delta',text:JSON.stringify(first)+'\n'})+'\n'+JSON.stringify({type:'error',message:'mất mạng'})+'\n');
  });
  const s=h.session();s.setRegion(regionForOverlay(1));
  await s.ui.send({type:'translate',requestId:'first',input:overlayInput});
  assert.equal(h.calls.length,1);await tick();assert.equal(h.calls.length,1);
  await s.ui.send({type:'translate',requestId:'retry',resume:true,input:overlayInput});
  const payload=JSON.parse(h.calls[1][1].body);assert.equal(payload.paragraphs.length,2);assert.equal(payload.paragraphs[0].runs[0].text,'nguồn hai');
  assert.equal(s.ui.events.find(e=>e.type==='paragraph'&&e.requestId==='retry').paragraph.id,'p2');
  s.ui.close();const reopened=h.session();reopened.setRegion(regionForOverlay(1));
  await reopened.ui.send({type:'translate',requestId:'new',input:overlayInput});assert.equal(JSON.parse(h.calls[2][1].body).paragraphs.length,3);reopened.ui.close();
});

test('reader rejection retains verified checkpoint for explicit retry',async()=>{
  let controller;
  const h=workerHarness(async()=>new Response(new ReadableStream({start(value){controller=value}})));
  const s=h.session();s.setRegion(regionForOverlay(1));
  const running=s.ui.send({type:'translate',requestId:'first',input:overlayInput});await tick();
  controller.enqueue(new TextEncoder().encode(JSON.stringify({type:'delta',text:JSON.stringify({...overlayParagraphs[0],runs:[{text:'dịch một',marks:[]}]})+'\n'})+'\n'));await tick();controller.error(Error('reader network failure'));await running;
  assert.equal(s.ui.events.at(-1).type,'error');assert.equal(h.calls.length,1);
  const retry=s.ui.send({type:'translate',requestId:'retry',resume:true,input:overlayInput});await tick();
  assert.equal(JSON.parse(h.calls[1][1].body).paragraphs.length,2);assert.equal(JSON.parse(h.calls[1][1].body).paragraphs[0].runs[0].text,'nguồn hai');
  controller.error(Error('reader network failure'));await retry;s.ui.close();
});
test('pause after validation while headers are pending unlocks and resumes from paragraph one',async()=>{
  let headers;
  const h=workerHarness(async(_url,options)=>new Promise((resolve,reject)=>{headers=resolve;options.signal.addEventListener('abort',()=>reject(Object.assign(Error('abort'),{name:'AbortError'})),{once:true})}));
  const s=h.session();s.setRegion(regionForOverlay(1));const first=s.ui.send({type:'translate',requestId:'first',input:overlayInput});await tick();
  assert.ok(s.ui.events.some(event=>event.type==='overlayStart'));await s.ui.send({type:'cancel'});await first;
  const retry=s.ui.send({type:'translate',requestId:'retry',resume:true,input:overlayInput});await tick();
  assert.equal(JSON.parse(h.calls[1][1].body).paragraphs.length,3);headers(new Response('{"type":"error","message":"test end"}\n'));await retry;s.ui.close();
});

test('native menu install/startup is idempotent and only authenticated latest tab/frame candidate dispatches', async()=>{
  const h=workerHarness();await Promise.all([h.handlers.installed(),h.handlers.startup()]);
  assert.equal(h.chrome.contextMenus.items.size,3);
  const root=h.chrome.contextMenus.items.get('inkport-boundary');assert.equal(root.title,'InkPort');
  assert.deepEqual(Array.from(root.contexts),['page','selection','link']);assert.ok(!('icons' in root));
  const s=h.session(),other=h.session(10),url='https://novel.example/chapter';
  s.setRegion({valid:true,revision:1,text:'test',count:1});other.setRegion({valid:true,revision:1,text:'test',count:1});
  const token='a'.repeat(32);
  const candidate=()=>s.page.send({type:'contextCandidate',token,pageURL:url});
  const click=(info={},tab={id:9,url})=>h.handlers.contextClick({menuItemId:'inkport-boundary-start',frameId:0,pageUrl:url,...info},tab);
  const commands=()=>s.page.events.filter(event=>event.type==='contextBoundary');
  for(const info of [{frameId:2},{editable:true},{mediaType:'image'},{pageUrl:'https://other.test/'},{menuItemId:'unknown'}]) {
    candidate();click(info);assert.equal(commands().length,0);click();assert.equal(commands().length,0);
  }
  candidate();click({}, {id:10,url});assert.equal(commands().length,0);
  s.ui.send({type:'contextCandidate',token,pageURL:url});s.page.send({type:'contextBoundary',kind:'start',token});assert.equal(commands().length,0);
  candidate();s.page.send({type:'contextCandidate',token:null});click();assert.equal(commands().length,0);
  candidate();s.setRegion({valid:true,revision:2,text:'test',count:1});click();assert.equal(commands().length,0);
  candidate();click();assert.equal(commands().length,1);assert.equal(commands()[0].kind,'start');click();assert.equal(commands().length,1);
  // Same-document navigation: the port URL stays old, the fresh candidate is current.
  const next=url+'#next';s.page.send({type:'contextCandidate',token,pageURL:next});click({pageUrl:next},{id:9,url:next});assert.equal(commands().length,2);
  assert.equal(h.calls.length,0);s.ui.close();other.ui.close();
  click();assert.equal(commands().length,2);
});
