import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';
const sources = await Promise.all(['detector.js','region.js','panel.js','fixtures/chapter.html'].map(path => readFile(new URL(path, import.meta.url), 'utf8')));
function setup(t, { trusted = false, panel = false } = {}) {
  const w = new Window({ url: 'https://novel.example/chapter' }); t.after(() => w.happyDOM.abort());
  w.document.body.innerHTML = sources[3];
  const frames = new Map(); let sequence = 0;
  w.requestAnimationFrame = fn => { frames.set(++sequence, fn); return sequence; };
  w.cancelAnimationFrame = id => frames.delete(id);
  const scrolls = []; w.scrollBy = (...args) => scrolls.push(args);
  w.Option = function(text,value) { const option=w.document.createElement('option');option.textContent=text;option.value=value;return option; };
  sources.slice(0,3).forEach(source => w.eval(source));
  let receive; const sent = [], changes = [];
  const mounted = panel ? w.InkportPanel({ send: m => sent.push(m), onMessage: fn => { receive = fn; }, close() {} }) : null;
  const region = mounted ? null : w.InkportRegion({ trusted });
  if (region) { region.onChange(event => changes.push(event)); region.command('detect'); }
  else { receive({type:'prompts',prompts:{}}); receive({type:'status',enabled:true}); receive({type:'models',models:[{slug:'test',name:'Test'}]}); }
  const root = mounted?.host.shadowRoot;
  t.after(() => mounted ? mounted.close() : region.close());
  let target = w.document.querySelector('#chapter p');
  w.document.elementsFromPoint = () => target ? [target, w.document.body] : [];
  const handle = kind => w.document.querySelector(`[data-boundary="${kind}"]`);
  const pointer = (node, type, extra = {}) => node.dispatchEvent(new w.PointerEvent(type, { bubbles:true, cancelable:true, pointerId:1, button:0, isPrimary:true, clientX:150, clientY:200, ...extra }));
  return { w, region, mounted, root, sent, changes, frames, scrolls, handle, pointer, target: value => { target = value; },
    paragraphs: Array.from(w.document.querySelectorAll('#chapter p:not([hidden])')), state: () => region?.state(),
    frame() { const [id, fn] = frames.entries().next().value; frames.delete(id); fn(); } };
}
test('Kéo ĐẦU cập nhật preview, giữ đúng handle/capture, chỉ xác nhận khi thả', t => {
  const s=setup(t), before=s.state().text, handle=s.handle('start');
  let captured, released;handle.setPointerCapture=id=>{captured=id;};handle.releasePointerCapture=id=>{released=id;};
  s.pointer(handle,'pointerdown');assert.equal(captured,1);assert.equal(s.state().valid,false);
  s.target(s.paragraphs[2]);s.pointer(s.w.document,'pointermove');s.frame();
  assert.equal(s.handle('start'),handle);assert.ok(!s.state().text.includes('那天清晨'));assert.notEqual(s.state().text,before);
  s.pointer(s.w.document,'pointerup');assert.equal(released,1);assert.equal(s.state().valid,true);assert.equal(s.frames.size,0);
});
test('Kéo CUỐI thu hẹp vùng; mốc đảo và vùng ngoài chương không thay vùng hợp lệ', t => {
  const s=setup(t);s.pointer(s.handle('start'),'pointerdown');s.target(s.paragraphs[2]);s.pointer(s.w.document,'pointerup');
  const initial=s.state().text;s.pointer(s.handle('end'),'pointerdown');
  s.target(s.paragraphs[0]);s.pointer(s.w.document,'pointermove');s.frame();assert.equal(s.state().text,initial);assert.equal(s.changes.at(-1).error,true);
  s.target(null);s.pointer(s.w.document,'pointermove');s.frame();assert.equal(s.state().text,initial);
  s.target(s.paragraphs[3]);s.pointer(s.w.document,'pointerup');assert.equal(s.state().count,3);assert.equal(s.state().valid,true);
});
test('Escape, pointercancel và lostpointercapture phục hồi chính xác vùng trước kéo', t => {
  const s=setup(t), before=s.state().text;
  for(const cancel of ['Escape','pointercancel','lostpointercapture']) {
    s.pointer(s.handle('start'),'pointerdown');s.target(s.paragraphs[2]);s.pointer(s.w.document,'pointermove');s.frame();assert.notEqual(s.state().text,before);
    if(cancel==='Escape')s.w.document.dispatchEvent(new s.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    else s.pointer(cancel==='lostpointercapture'?s.handle('start'):s.w.document,cancel);
    assert.equal(s.state().text,before);assert.equal(s.state().valid,true);assert.equal(s.frames.size,0);
  }
});
test('Pointer khác và click tổng hợp trong production không thay vùng chọn', t => {
  const s=setup(t), before=s.state().text;
  s.pointer(s.handle('start'),'pointerdown');s.target(s.paragraphs[2]);s.pointer(s.w.document,'pointermove',{pointerId:2});s.pointer(s.w.document,'pointerup',{pointerId:2});assert.equal(s.state().text,before);assert.equal(s.state().valid,false);
  s.pointer(s.w.document,'pointercancel');
  const p=setup(t,{trusted:true});p.pointer(p.handle('start'),'pointerdown');assert.equal(p.state().valid,true);assert.equal(p.frames.size,0);
});
test('Kéo gần mép tự cuộn; thả/đóng dừng animation và gỡ mốc', t => {
  const s=setup(t);s.pointer(s.handle('start'),'pointerdown',{clientY:5});s.frame();assert.ok(s.scrolls[0][1]<0);
  s.pointer(s.w.document,'pointermove',{clientY:s.w.innerHeight-5});s.frame();assert.ok(s.scrolls.at(-1)[1]>0);
  s.region.close();assert.equal(s.frames.size,0);assert.equal(s.w.document.querySelectorAll('[data-boundary]').length,0);
  const text=s.state().text;s.pointer(s.w.document,'pointerup');assert.equal(s.state().text,text);
});
test('DOM thay đổi trong khi kéo vô hiệu vùng và dừng cuộn', async t => {
  const s=setup(t);s.pointer(s.handle('start'),'pointerdown');s.paragraphs[2].textContent+=' Nội dung mới';
  await new Promise(r=>setTimeout(r,5));assert.equal(s.state().valid,false);assert.equal(s.frames.size,0);assert.equal(s.handle('start'),null);
});
test('Bảng dịch nhận đúng vùng sau kéo và không cho dịch trong khi đang kéo', t => {
  const s=setup(t,{panel:true}), $=id=>s.root.getElementById(id);
  assert.equal($('translate').disabled,false);
  s.pointer(s.handle('start'),'pointerdown');assert.equal($('translate').disabled,true);
  s.target(s.paragraphs[2]);s.pointer(s.w.document,'pointermove');s.frame();const preview=$('source').value;assert.ok(!preview.includes('那天清晨'));
  $('translate').click();assert.equal(s.sent.some(m=>m.type==='translate'),false);
  s.pointer(s.w.document,'pointerup');assert.equal($('translate').disabled,false);$('translate').click();
  assert.equal(s.sent.find(m=>m.type==='translate').input.text,preview);
});
test('Mốc hỗ trợ bàn phím để chọn đoạn và click không kích hoạt trang nguồn', t => {
  const s=setup(t), handle=s.handle('start');let clicked=false;
  s.w.document.addEventListener('click',()=>{clicked=true;});handle.click();assert.equal(clicked,false);
  handle.dispatchEvent(new s.w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));s.paragraphs[2].click();
  assert.ok(!s.state().text.includes('那天清晨'));assert.equal(s.state().valid,true);
});

test('Kéo một mốc giữ nguyên điểm cắt của mốc còn lại trong vùng bôi đen', t => {
  for (const kind of ['start','end']) {
    const s=setup(t);const first=s.paragraphs[0].firstChild,last=s.paragraphs[3].firstChild;
    const range=s.w.document.createRange();range.setStart(first,8);range.setEnd(last,20);
    const selection=s.w.getSelection();selection.removeAllRanges();selection.addRange(range);s.region.command('selection');
    const original=s.state().text;s.pointer(s.handle(kind),'pointerdown');
    s.target(s.paragraphs[2]);s.pointer(s.w.document,'pointerup');
    if(kind==='start') { assert.ok(s.state().text.endsWith(last.textContent.slice(0,20)));assert.ok(!s.state().text.startsWith(first.textContent)); }
    else { assert.ok(s.state().text.startsWith(first.textContent.slice(8)));assert.ok(!s.state().text.endsWith(last.textContent.slice(0,20))); }
    assert.notEqual(s.state().text,original);assert.equal(s.state().valid,true);
  }
});
test('Lệnh chọn mốc ngắt kéo khôi phục cả preview và vị trí highlight', t => {
  const s=setup(t),original=s.state().text;let mark=s.handle('start');
  let y=10;s.w.Range.prototype.getBoundingClientRect=()=>({left:30,top:y,right:100,bottom:y+10});
  s.region.command('detect');mark=s.handle('start');const before=mark.style.top;
  s.pointer(mark,'pointerdown');y=200;s.target(s.paragraphs[2]);s.pointer(s.w.document,'pointermove');s.frame();assert.equal(mark.style.top,'200px');
  y=10;s.region.command('start');assert.equal(s.state().text,original);assert.equal(mark.style.top,before);assert.equal(s.frames.size,0);
});
test('Pointermove được gộp mỗi frame; tự cuộn dùng khung đọc gần nhất', t => {
  const s=setup(t),chapter=s.w.document.getElementById('chapter');
  chapter.style.overflowY='auto';Object.defineProperty(chapter,'scrollHeight',{value:2000});Object.defineProperty(chapter,'clientHeight',{value:400});
  chapter.getBoundingClientRect=()=>({top:100,bottom:500,left:0,right:500});const scrolls=[];chapter.scrollBy=(...args)=>scrolls.push(args);
  let hitTests=0;s.w.document.elementsFromPoint=()=>{hitTests++;return [s.paragraphs[2]];};
  s.pointer(s.handle('start'),'pointerdown',{clientY:200});
  for(let i=0;i<100;i++)s.pointer(s.w.document,'pointermove',{clientY:495});
  assert.equal(hitTests,0);s.frame();assert.equal(hitTests,1);assert.ok(scrolls[0][1]>0);assert.equal(s.scrolls.length,0);
  s.pointer(s.w.document,'pointercancel');assert.equal(s.frames.size,0);
});

test('Qidian: thêm và đổi bộ đếm bình luận khi kéo không xóa mốc; nội dung thật đổi vẫn bị chặn', async t => {
  const s=setup(t),main=s.w.document.querySelector('main');
  main.id='c-fixture';main.className='content';main.dataset.type='cjk';
  s.region.command('detect');s.pointer(s.handle('start'),'pointerdown');
  s.paragraphs[0].insertAdjacentHTML('beforeend','<span class="review"><span class="review-count">6</span></span>');
  await new Promise(r=>setTimeout(r,5));assert.ok(s.handle('start'));assert.equal(s.frames.size,1);
  s.target(s.paragraphs[2]);s.pointer(s.w.document,'pointermove');s.frame();
  s.paragraphs[2].insertAdjacentHTML('beforeend','<span class="review"><span class="review-count">COMMENT_SENTINEL_123</span></span>');
  s.paragraphs[0].querySelector('.review-count').textContent='7';
  await new Promise(r=>setTimeout(r,5));s.pointer(s.w.document,'pointerup');
  assert.equal(s.state().valid,true);assert.ok(s.handle('start'));assert.equal(s.changes.some(e=>e.message?.includes('vùng cũ')),false);
  assert.equal(s.state().text.includes('COMMENT_SENTINEL_123'),false);
  assert.ok(s.state().text.startsWith(s.paragraphs[2].firstChild.textContent));
  s.paragraphs[2].firstChild.textContent+=' 正文改变';await new Promise(r=>setTimeout(r,5));
  assert.equal(s.state().valid,false);assert.equal(s.handle('start'),null);
});

test('Kéo hai mốc giữa cùng câu theo từ, giữ điểm cắt còn lại và từ chối mốc đảo', t => {
  const s=setup(t), p=s.paragraphs[2];
  p.textContent='Một câu chuyện rất dài với nhiều từ để chọn chính xác.';
  s.region.command('detect');s.target(p);
  let offset=9;s.w.document.caretPositionFromPoint=()=>({offsetNode:p.firstChild,offset});
  s.pointer(s.handle('start'),'pointerdown');s.pointer(s.w.document,'pointerup');
  assert.ok(s.state().text.startsWith('chuyện rất dài'));
  offset=20;s.pointer(s.handle('end'),'pointerdown');s.pointer(s.w.document,'pointerup');
  assert.equal(s.state().text,'chuyện rất dài');assert.equal(s.state().valid,true);
  offset=40;s.pointer(s.handle('start'),'pointerdown');s.pointer(s.w.document,'pointerup');
  assert.equal(s.state().text,'chuyện rất dài');assert.equal(s.state().valid,true);
});

test('Caret Chrome cắt từ qua thẻ inline; Esc khôi phục đúng offset', t => {
  const s=setup(t),p=s.paragraphs[2];p.innerHTML='Before <em>hel</em>lo world after';
  s.region.command('detect');s.target(p);
  const node=p.querySelector('em').firstChild;
  s.w.document.caretRangeFromPoint=()=>{const r=s.w.document.createRange();r.setStart(node,1);r.collapse(true);return r;};
  s.pointer(s.handle('start'),'pointerdown');s.pointer(s.w.document,'pointerup');
  assert.ok(s.state().text.startsWith('hello world'));
  const before=s.state().text;
  s.w.document.caretRangeFromPoint=()=>{const r=s.w.document.createRange();r.setStart(p.lastChild,6);r.collapse(true);return r;};
  s.pointer(s.handle('start'),'pointerdown');s.pointer(s.w.document,'pointermove');s.frame();
  assert.ok(s.state().text.startsWith('world after'));
  s.w.document.dispatchEvent(new s.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(s.state().text,before);
});

test('Tiếng Trung dùng phân đoạn từ thay vì chọn nguyên dòng; caret ngoài vùng bị bỏ qua', t => {
  const s=setup(t),p=s.paragraphs[2];p.textContent='他慢慢打开房门，然后走进房间。';
  s.region.command('detect');s.target(p);s.w.document.documentElement.lang='zh';
  const parts=Array.from(new Intl.Segmenter('zh',{granularity:'word'}).segment(p.textContent));
  const part=parts.find(part=>part.isWordLike && part.index>4);
  s.w.document.caretPositionFromPoint=()=>({offsetNode:p.firstChild,offset:part.index+1});
  s.pointer(s.handle('start'),'pointerdown');s.pointer(s.w.document,'pointerup');
  assert.ok(s.state().text.startsWith(p.textContent.slice(part.index)));
  const before=s.state().text;s.w.document.caretPositionFromPoint=()=>({offsetNode:s.paragraphs[0].firstChild,offset:3});
  s.pointer(s.handle('end'),'pointerdown');s.pointer(s.w.document,'pointerup');assert.equal(s.state().text,before);
});

test('Bấm chọn mốc giữa câu cũng dùng từ và giữ mốc còn lại', t => {
  const s=setup(t),p=s.paragraphs[2];p.textContent='alpha beta gamma delta';s.region.command('detect');
  let offset=8;s.w.document.caretPositionFromPoint=()=>({offsetNode:p.firstChild,offset});
  s.region.command('start');p.dispatchEvent(new s.w.MouseEvent('click',{bubbles:true,cancelable:true}));
  assert.ok(s.state().text.startsWith('beta gamma'));
  offset=14;s.region.command('end');p.dispatchEvent(new s.w.MouseEvent('click',{bubbles:true,cancelable:true}));
  assert.equal(s.state().text,'beta gamma');
});

test('Từ hai bên BR không bị ghép khi kéo', t => {
  const s=setup(t),p=s.paragraphs[2];p.innerHTML='hello<br>world';s.region.command('detect');s.target(p);
  s.w.document.caretPositionFromPoint=()=>({offsetNode:p.lastChild,offset:2});
  s.pointer(s.handle('start'),'pointerdown');s.pointer(s.w.document,'pointerup');
  assert.ok(s.state().text.startsWith('world'));assert.ok(!s.state().text.startsWith('hello'));
});

test('Không tự nhận diện được vẫn đặt mốc lần đầu theo từ', t => {
  const s=setup(t);s.w.document.body.innerHTML='<p>alpha beta gamma delta</p>';s.region.command('detect');
  assert.equal(s.state().valid,false);const p=s.w.document.querySelector('p');let offset=8;
  s.w.document.caretPositionFromPoint=()=>({offsetNode:p.firstChild,offset});
  s.region.command('start');p.click();offset=14;s.region.command('end');p.click();
  assert.equal(s.state().text,'beta gamma');assert.equal(s.state().valid,true);
});

test('Vùng chỉ có khoảng trắng không gây lỗi hoặc làm dừng kéo', t => {
  const s=setup(t),p=s.paragraphs[2];p.textContent='alpha beta';
  const range=s.w.document.createRange();range.setStart(p.firstChild,0);range.setEnd(p.firstChild,6);
  const selection=s.w.getSelection();selection.removeAllRanges();selection.addRange(range);s.region.command('selection');s.target(p);
  s.w.document.caretPositionFromPoint=()=>({offsetNode:p.firstChild,offset:5});
  s.pointer(s.handle('start'),'pointerdown');s.pointer(s.w.document,'pointermove');s.frame();
  assert.equal(s.state().text,'alpha');assert.equal(s.frames.size,1);assert.equal(s.changes.at(-1).error,true);
  s.pointer(s.w.document,'pointercancel');assert.equal(s.state().valid,true);
});

test('Context menu uses the glyph under either caret half, preserves opposite offset and source nodes', t => {
  for (const affinity of [0,1,2]) {
    const s=setup(t),p=s.paragraphs[2];p.innerHTML='alpha <b>be</b><i>ta</i> gamma delta';
    const nodes=[p.firstChild,p.querySelector('b').firstChild,p.querySelector('i').firstChild,p.lastChild];
    const range=s.w.document.createRange();range.setStart(nodes[0],2);range.setEnd(nodes[3],9);
    const selection=s.w.getSelection();selection.removeAllRanges();selection.addRange(range);s.region.command('selection');
    s.w.document.caretPositionFromPoint=()=>({offsetNode:affinity===2?nodes[0]:nodes[1],offset:affinity===2?nodes[0].length:affinity});
    s.w.Range.prototype.getClientRects=function(){return this.startContainer===nodes[1]&&this.startOffset===0&&this.endOffset===1?[{left:10,right:20,top:10,bottom:20}]:[]};
    const event={target:p,clientX:affinity?18:12,clientY:15,composedPath:()=>[p]};
    const before=s.state();assert.equal(s.region.captureContext(event),true);assert.equal(s.state().text,before.text);
    assert.equal(s.region.applyContext('start'),true);assert.equal(s.state().text,'beta gamma de');
    assert.deepEqual([...p.childNodes],[nodes[0],p.querySelector('b'),p.querySelector('i'),nodes[3]]);
    assert.equal(s.region.applyContext('end'),false);
    // Set the end at the left half of the first glyph: it still includes all of beta.
    assert.equal(s.region.captureContext(event),true);assert.equal(s.region.applyContext('end'),true);assert.equal(s.state().text,'beta');
  }
});

test('Context candidates reject blank, editable, InkPort UI, stale snapshots, revisions and closed sessions', t => {
  const s=setup(t),p=s.paragraphs[2];p.textContent='alpha beta gamma delta';s.region.command('detect');
  const node=p.firstChild;
  s.w.document.caretPositionFromPoint=()=>({offsetNode:node,offset:7});
  s.w.Range.prototype.getClientRects=function(){return this.startContainer===node&&this.startOffset===7&&this.endOffset===8?[{left:10,right:20,top:10,bottom:20}]:[]};
  const event={target:p,clientX:15,clientY:15,composedPath:()=>[p]};
  const before=s.state().text;
  assert.equal(s.region.captureContext(event),true);
  assert.equal(s.region.captureContext({...event,clientX:99}),false);assert.equal(s.region.applyContext('start'),false);
  p.contentEditable='true';assert.equal(s.region.captureContext(event),false);p.removeAttribute('contenteditable');
  assert.equal(s.region.captureContext({...event,composedPath:()=>[s.handle('start')]}),false);
  assert.equal(s.region.captureContext(event),true);node.textContent+=' changed';assert.equal(s.region.applyContext('start'),false);
  node.textContent='alpha beta gamma delta';s.region.command('detect');
  assert.equal(s.region.captureContext(event),true);s.region.command('detect');assert.equal(s.region.applyContext('start'),false);
  assert.equal(s.region.captureContext(event),true);s.region.close();assert.equal(s.region.applyContext('start'),false);
  assert.ok(before.includes('alpha'));
});

test('Context word segmentation includes CJK and rejects reversed bounds without changing the region', t => {
  const s=setup(t),p=s.paragraphs[2];p.textContent='他慢慢打开房门，然后走进房间。';s.w.document.documentElement.lang='zh';s.region.command('detect');
  const part=Array.from(new Intl.Segmenter('zh',{granularity:'word'}).segment(p.textContent)).find(part=>part.isWordLike&&part.index>4);
  s.w.document.caretPositionFromPoint=()=>({offsetNode:p.firstChild,offset:part.index+1});
  s.w.Range.prototype.getClientRects=function(){return this.startContainer===p.firstChild&&this.startOffset===part.index&&this.endOffset===part.index+1?[{left:10,right:20,top:10,bottom:20}]:[]};
  const event={target:p,clientX:15,clientY:15,composedPath:()=>[p]};
  assert.equal(s.region.captureContext(event),true);assert.equal(s.region.applyContext('start'),true);
  assert.ok(s.state().text.startsWith(p.textContent.slice(part.index)));
  assert.equal(s.region.captureContext(event),true);assert.equal(s.region.applyContext('end'),true);assert.equal(s.state().text,part.segment);
  // End at an earlier word than the current start.
  s.w.document.caretPositionFromPoint=()=>({offsetNode:p.firstChild,offset:1});
  s.w.Range.prototype.getClientRects=function(){return this.startOffset===0&&this.endOffset===1?[{left:10,right:20,top:10,bottom:20}]:[]};
  const before=s.state();assert.equal(s.region.captureContext(event),true);assert.equal(s.region.applyContext('end'),false);
  assert.equal(s.state().text,before.text);assert.equal(s.state().revision,before.revision);assert.equal(s.changes.at(-1).error,true);
});

test('Context respects noneditable islands and rechecks inherited editability before applying', t => {
  const s=setup(t),p=s.paragraphs[2];p.textContent='alpha beta gamma delta';s.region.command('detect');
  const node=p.firstChild,parent=p.parentElement;
  s.w.document.caretPositionFromPoint=()=>({offsetNode:node,offset:7});
  s.w.Range.prototype.getClientRects=function(){return this.startContainer===node&&this.startOffset===7&&this.endOffset===8?[{left:10,right:20,top:10,bottom:20}]:[]};
  const event={target:p,clientX:15,clientY:15,composedPath:()=>[p,parent]};
  parent.setAttribute('contenteditable','true');p.setAttribute('contenteditable','false');
  assert.equal(s.region.captureContext(event),true);assert.equal(s.region.applyContext('start'),true);
  assert.ok(s.state().text.startsWith('beta gamma delta'));
  parent.removeAttribute('contenteditable');p.removeAttribute('contenteditable');
  assert.equal(s.region.captureContext(event),true);const before=s.state();
  parent.setAttribute('contenteditable','true');
  assert.equal(s.region.applyContext('end'),false);assert.equal(s.state().text,before.text);assert.equal(s.state().revision,before.revision);
  assert.equal(s.region.captureContext(event),false);
});

test('Repeated context commands resolve original words beneath either owned boundary badge', t => {
  const s=setup(t),p=s.paragraphs[2];p.textContent='alpha beta gamma delta';s.region.command('detect');
  assert.equal(s.handle('start').style.transform,'translateY(-100%)');
  assert.equal(s.handle('end').style.transform,'none');
  const node=p.firstChild;let offset=7;
  s.w.document.caretPositionFromPoint=()=>({offsetNode:node,offset});
  s.w.Range.prototype.getClientRects=function(){return this.startContainer===node&&this.startOffset===offset&&this.endOffset===offset+1?[{left:10,right:20,top:10,bottom:20}]:[]};
  const event=target=>({target,clientX:15,clientY:15,composedPath:()=>[target,s.w.document.documentElement]});
  assert.equal(s.region.captureContext(event(p)),true);assert.equal(s.region.applyContext('start'),true);
  s.w.document.elementFromPoint=()=>{
    for(const kind of ['start','end']) assert.equal(s.handle(kind).style.pointerEvents,'none');
    return p;
  };
  for(const [kind,at,expected] of [['end',18,'beta gamma delta'],['start',12,'gamma delta'],['end',12,'gamma'],['start',7,'beta gamma'],['end',18,'beta gamma delta']]) {
    offset=at;const badge=s.handle(kind);
    assert.equal(s.region.captureContext(event(badge)),true,kind+' must resolve source under badge');
    assert.equal(badge.style.pointerEvents,'auto');assert.equal(s.region.applyContext(kind),true);assert.equal(s.state().text,expected);
    assert.equal(p.firstChild,node);assert.equal(node.textContent,'alpha beta gamma delta');
  }
  const foreign=s.w.document.createElement('div');foreign.dataset.inkport='panel';s.w.document.body.append(foreign);
  assert.equal(s.region.captureContext(event(foreign)),false);foreign.remove();
});

test('Context menu accepts punctuation like CJK full stop while still rejecting whitespace', t => {
  const s=setup(t),p=s.paragraphs[2];p.textContent='他已经长大了，稚嫩可爱。 下一句';s.w.document.documentElement.lang='zh';s.region.command('detect');
  const node=p.firstChild;
  const periodAt=p.textContent.indexOf('。'),spaceAt=p.textContent.indexOf(' ');
  let offset=periodAt;
  s.w.document.caretPositionFromPoint=()=>({offsetNode:node,offset});
  s.w.Range.prototype.getClientRects=function(){return this.startContainer===node&&this.startOffset===offset&&this.endOffset===offset+1?[{left:10,right:20,top:10,bottom:20}]:[]};
  const event={target:p,clientX:15,clientY:15,composedPath:()=>[p]};
  assert.equal(s.region.captureContext(event),true);
  assert.equal(s.region.applyContext('end'),true);
  assert.ok(s.state().text.endsWith('他已经长大了，稚嫩可爱。'));
  offset=spaceAt;
  assert.equal(s.region.captureContext(event),false);
});
