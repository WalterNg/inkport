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
  const animations = [];
  w.Element.prototype.animate = function(keyframes, options) {
    const animation = {keyframes, options, canceled: false, cancel() { this.canceled = true; }};
    animations.push(animation); return animation;
  };
  const indicator = () => w.document.querySelector('[data-inkport=hover-progress]');
  return {w,overlay,segments,boxes,advance,move,card,timers,animations,indicator};
}
test('comparison requires a continuous 2500ms dwell on one paragraph, keeps both versions and source identity', async t => {
  const s = await setup(t), original = s.segments[0].element.firstChild;
  s.move(); const indicator = s.indicator(); assert.ok(indicator);
  assert.equal(indicator.style.pointerEvents, 'none');
  assert.match(indicator.shadowRoot.textContent, /So sánh/);
  assert.equal(s.animations[0].options.duration, 2500);
  assert.equal(s.animations[0].options.easing, 'linear');
  s.advance(2499); assert.equal(s.card(),null);
  s.move(40,120); assert.equal(s.indicator(), indicator); assert.equal(s.animations.length, 1);
  assert.equal(indicator.style.left, '54px'); s.advance(1);
  assert.equal(s.indicator(), null); assert.equal(s.animations[0].canceled, true);
  assert.ok(s.card()); assert.equal(s.card().style.top,'84px');
  assert.equal(s.card().querySelector('[data-inkport=compare-translation]').textContent,'Bản dịch');
  assert.equal(s.card().querySelector('[data-inkport=compare-original]').textContent,'Original bold');
  assert.equal(s.segments[0].element.firstChild,original);
  assert.match(s.w.document.querySelector('[data-inkport=compare-backdrop]').style.cssText,/blur\(4px\)/);
  s.move(800,700); assert.equal(s.card(),null);
  s.move(); s.advance(2000); const old = s.animations.at(-1); s.move(30,210); assert.equal(old.canceled, true); assert.ok(s.indicator()); s.advance(1000); assert.equal(s.card(),null);
  s.advance(2000); assert.ok(s.card());
});
test('leaving early resets dwell; touch and drag do not start comparisons', async t => {
  const s = await setup(t);
  s.move(); s.advance(2000); s.move(800,700); s.advance(1000); assert.equal(s.card(),null);
  s.move(); s.advance(2499); assert.equal(s.card(),null); s.advance(1); assert.ok(s.card());
  s.move(30,110,{buttons:1}); assert.equal(s.card(),null);
  s.move(30,110,{pointerType:'touch'}); s.advance(2500); assert.equal(s.card(),null);
});
test('scroll, resize, blur, Escape, visibility, hide and close clean comparisons and pending timers', async t => {
  const s = await setup(t);
  for (const [target,event] of [[s.w,new s.w.Event('scroll')],[s.w,new s.w.Event('resize')],[s.w,new s.w.Event('blur')],[s.w.document,new s.w.KeyboardEvent('keydown',{key:'Escape'})],[s.w.document,new s.w.Event('visibilitychange')],[s.w.document,new s.w.PointerEvent('pointerout')]]) {
    s.move(); s.advance(2500); assert.ok(s.card()); target.dispatchEvent(event); assert.equal(s.card(),null);
    s.move(); s.advance(1000); target.dispatchEvent(event); assert.equal(s.indicator(),null); assert.equal(s.animations.at(-1).canceled,true); s.advance(2000); assert.equal(s.card(),null);
  }
  s.move(); s.advance(2500); s.overlay.settings({visible:false}); assert.equal(s.card(),null);
  s.move(); s.advance(2500); assert.equal(s.card(),null);
  s.overlay.settings({visible:true}); s.move(); s.overlay.close(); s.advance(2500);
  assert.equal(s.w.document.querySelectorAll('[data-inkport]').length,0);
  assert.equal(s.timers.size,0);
});
test('comparison permits selection and internal scrolling, while Inkport controls suppress dwell', async t => {
  const s = await setup(t); s.move(); s.advance(2500);
  const card = s.card();
  card.dispatchEvent(new s.w.PointerEvent('pointerdown',{bubbles:true,buttons:1}));
  card.dispatchEvent(new s.w.PointerEvent('pointermove',{bubbles:true,buttons:1,pointerType:'mouse'}));
  card.dispatchEvent(new s.w.Event('scroll',{bubbles:true})); assert.equal(s.card(),card);
  s.w.document.dispatchEvent(new s.w.KeyboardEvent('keydown',{key:'Escape'}));
  const control = s.w.document.createElement('button'); control.dataset.inkport='mark'; s.w.document.body.append(control);
  control.dispatchEvent(new s.w.PointerEvent('pointermove',{bubbles:true,clientX:30,clientY:110,pointerType:'mouse'}));
  s.advance(2500); assert.equal(s.card(),null); control.remove();
});

test('hover cue stays in the viewport and clears on early exit, touch, drag, click and hide', async t => {
  const s = await setup(t);
  s.w.innerWidth = 340; s.w.innerHeight = 240;
  s.move(310, 230); assert.equal(s.indicator().style.left, '220px'); assert.equal(s.indicator().style.top, '200px');
  s.w.innerWidth = 90; s.move(30, 110); assert.equal(s.indicator().style.left, '8px');
  s.w.innerWidth = 1024; s.w.innerHeight = 768;
  s.move(); const first = s.indicator();
  assert.ok(first); s.move(800, 700); assert.equal(s.indicator(), null);
  for (const extra of [{pointerType:'touch'}, {buttons:1}]) {
    s.move(); s.move(30,110,extra); assert.equal(s.indicator(), null);
  }
  s.move(); s.w.document.dispatchEvent(new s.w.PointerEvent('pointerdown')); assert.equal(s.indicator(),null);
  s.move(); s.overlay.settings({visible:false}); assert.equal(s.indicator(),null);
  assert.ok(s.animations.every(animation=>animation.canceled));
});

test('reduced motion uses discrete progress with the same 2500ms dwell', async t => {
  const s = await setup(t); s.w.matchMedia = () => ({matches:true});
  s.move(); assert.equal(s.animations[0].options.easing, 'steps(5, end)');
  assert.equal(s.animations[0].options.duration, 2500);
  s.advance(2499); assert.equal(s.card(),null); s.advance(1); assert.ok(s.card()); assert.equal(s.indicator(),null);
});

test('comparison surface stays warm cream when opacity is 100% (no blue channel corruption)', async t => {
  const s = await setup(t);
  s.overlay.settings({ opacity: 1 });
  s.move(); s.advance(2500);
  const bg = s.card().querySelector('[data-inkport=compare-translation]').style.backgroundColor;
  assert.match(bg, /248,\s*245,\s*236/);
});
