import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Window} from 'happy-dom';
const source = await readFile(new URL('./overlay.js', import.meta.url), 'utf8');
async function setup(t) {
  const w = new Window(); w.document.body.innerHTML = '<p>Original <b>bold</b></p><p>Second</p>';
  w.eval(source);
  const segments = [...w.document.querySelectorAll('p')].map((element, i) => {
    const range = w.document.createRange(); range.selectNodeContents(element);
    const rect = {left:20, top:100 + i * 100, width:300, height:40, right:320, bottom:140 + i * 100};
    element.getBoundingClientRect = range.getBoundingClientRect = () => rect;
    range.getClientRects = () => [rect];
    return {id:`p${i}`,element,range,runs:[{text:element.textContent,marks:['bold']}]};
  });
  const overlay = w.InkportOverlay(segments);
  segments.forEach(s => overlay.add({id:s.id,runs:[{text:'Bản dịch',marks:[]}]}));
  await new Promise(resolve => setTimeout(resolve, 35));
  const boxes = [...w.document.querySelectorAll('[data-inkport=overlay]')];
  boxes.forEach((box, i) => { box.getBoundingClientRect = segments[i].range.getBoundingClientRect; });
  w.dispatchEvent(new w.Event('resize'));
  await new Promise(resolve => setTimeout(resolve, 35));
  let now = 0, id = 0; const timers = new Map();
  w.setTimeout = (fn, delay) => { timers.set(++id,{fn,at:now+delay}); return id; };
  w.clearTimeout = key => timers.delete(key);
  const advance = ms => { now += ms; for (const [key, timer] of [...timers]) if (timer.at <= now) { timers.delete(key); timer.fn(); } };
  const move = (x=30,y=110, extra={}) => w.document.body.dispatchEvent(new w.PointerEvent('pointermove',{clientX:x,clientY:y,pointerType:'mouse',bubbles:true,...extra}));
  const card = () => w.document.querySelector('[data-inkport=comparison]');
  t.after(async () => { overlay.close(); await w.happyDOM.abort(); });
  return {w,overlay,segments,boxes,advance,move,card,timers};
}
test('comparison requires a continuous 3000ms dwell on one paragraph, keeps both versions and source identity', async t => {
  const s = await setup(t), original = s.segments[0].element.firstChild;
  s.move(); s.advance(2999); assert.equal(s.card(),null);
  s.move(40,120); s.advance(1);
  assert.ok(s.card()); assert.equal(s.card().style.top,'84px');
  assert.equal(s.card().querySelector('[data-inkport=compare-translation]').textContent,'Bản dịch');
  assert.equal(s.card().querySelector('[data-inkport=compare-original]').textContent,'Original bold');
  assert.equal(s.segments[0].element.firstChild,original);
  assert.match(s.w.document.querySelector('[data-inkport=compare-backdrop]').style.cssText,/blur\(4px\)/);
  s.move(800,700); assert.equal(s.card(),null);
  s.move(); s.advance(2000); s.move(30,210); s.advance(1000); assert.equal(s.card(),null);
  s.advance(2000); assert.ok(s.card());
});
test('leaving early resets dwell; touch and drag do not start comparisons', async t => {
  const s = await setup(t);
  s.move(); s.advance(2000); s.move(800,700); s.advance(1000); assert.equal(s.card(),null);
  s.move(); s.advance(2999); assert.equal(s.card(),null); s.advance(1); assert.ok(s.card());
  s.move(30,110,{buttons:1}); assert.equal(s.card(),null);
  s.move(30,110,{pointerType:'touch'}); s.advance(3000); assert.equal(s.card(),null);
});
test('scroll, resize, blur, Escape, visibility, hide and close clean comparisons and pending timers', async t => {
  const s = await setup(t);
  for (const [target,event] of [[s.w,new s.w.Event('scroll')],[s.w,new s.w.Event('resize')],[s.w,new s.w.Event('blur')],[s.w.document,new s.w.KeyboardEvent('keydown',{key:'Escape'})],[s.w.document,new s.w.Event('visibilitychange')],[s.w.document,new s.w.PointerEvent('pointerout')]]) {
    s.move(); s.advance(3000); assert.ok(s.card()); target.dispatchEvent(event); assert.equal(s.card(),null);
    s.move(); s.advance(1000); target.dispatchEvent(event); s.advance(2000); assert.equal(s.card(),null);
  }
  s.move(); s.advance(3000); s.overlay.settings({visible:false}); assert.equal(s.card(),null);
  s.move(); s.advance(3000); assert.equal(s.card(),null);
  s.overlay.settings({visible:true}); s.move(); s.overlay.close(); s.advance(3000);
  assert.equal(s.w.document.querySelectorAll('[data-inkport]').length,0);
  assert.equal(s.timers.size,0);
});
test('comparison permits selection and internal scrolling, while Inkport controls suppress dwell', async t => {
  const s = await setup(t); s.move(); s.advance(3000);
  const card = s.card();
  card.dispatchEvent(new s.w.PointerEvent('pointerdown',{bubbles:true,buttons:1}));
  card.dispatchEvent(new s.w.PointerEvent('pointermove',{bubbles:true,buttons:1,pointerType:'mouse'}));
  card.dispatchEvent(new s.w.Event('scroll',{bubbles:true})); assert.equal(s.card(),card);
  s.w.document.dispatchEvent(new s.w.KeyboardEvent('keydown',{key:'Escape'}));
  const control = s.w.document.createElement('button'); control.dataset.inkport='mark'; s.w.document.body.append(control);
  control.dispatchEvent(new s.w.PointerEvent('pointermove',{bubbles:true,clientX:30,clientY:110,pointerType:'mouse'}));
  s.advance(3000); assert.equal(s.card(),null); control.remove();
});
