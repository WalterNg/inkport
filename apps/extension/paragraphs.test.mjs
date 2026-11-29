import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Window} from 'happy-dom';
import {workerHarness, tick} from './worker-harness.mjs';
const sources = await Promise.all(['detector','paragraphs','overlay','region'].map(name => readFile(new URL(`./${name}.js`, import.meta.url), 'utf8')));
function setup(html) { const w = new Window(); w.document.body.innerHTML = html; sources.forEach(source => w.eval(source)); return w; }
test('segments split div BR, retain p line breaks/marks and exact selection offsets without source mutation', () => {
  const w = setup('<article><h2>Title</h2><div>One <b>bold</b><br>Two <i>italic</i></div><p>Before <b>selected</b> after<br>end</p></article>');
  const D = w.InkportDetector, P = w.InkportParagraphs;
  const snap = D.snapshot(D.blocks()); const nodes = snap.nodes.map(item => item.node);
  const segments = P.build(snap); assert.equal(segments.length, 4);
  assert.deepEqual([...segments[1].runs[1].marks], ['bold']); assert.match(segments[3].runs.map(r=>r.text).join(''), /after\nend/);
  const p = w.document.querySelector('p'), range = w.document.createRange(); range.setStart(p.firstChild, 3); range.setEnd(p.querySelector('b').firstChild, 4);
  const selected = P.build(D.fromSelection({rangeCount:1,isCollapsed:false,getRangeAt:()=>range}));
  assert.equal(selected[0].runs.map(r=>r.text).join(''), 'ore sele');
  assert.equal(selected[0].prefix.map(r=>r.text).join(''), 'Bef'); assert.equal(selected[0].suffix.map(r=>r.text).join(''), 'cted after\nend');
  assert.ok(snap.valid()); assert.ok(nodes.every((node,i)=>node===snap.nodes[i].node)); w.happyDOM.abort();
});
test('parser accepts arbitrary chunk boundaries, only publishes complete records, preserves whitespace and rejects missing/reordered/formats/duplicate', () => {
  const w = setup('<p>A<b>B</b> <i>C</i></p>'), P = w.InkportParagraphs;
  const expected = P.metadata(P.build(w.InkportDetector.snapshot(w.InkportDetector.blocks())));
  const text = JSON.stringify(expected[0]) + '\n', received = []; const parser = P.parser(expected, item=>received.push(item));
  for (let i=0;i<text.length-1;i++) parser.push(text[i]); assert.equal(received.length,0); parser.push('\n'); assert.equal(received.length,1); parser.finish();
  for (const wrong of [{...expected[0],id:'p2'}, {...expected[0],runs:[]}, {...expected[0],runs:expected[0].runs.map(r=>({...r,marks:['italic']}))}]) assert.throws(()=>P.parser(expected,()=>{}).push(JSON.stringify(wrong)+'\n'));
  assert.throws(()=>P.parser(expected,()=>{}).finish()); const duplicate=P.parser(expected,()=>{}); duplicate.push(text); assert.throws(()=>duplicate.push(text));
  assert.throws(()=>P.parser(expected,()=>{}).push('x'.repeat(200001))); w.happyDOM.abort();
});
test('overlay toggles computed display, preserves snapshots and removes every owned overlay/spacer on close', async () => {
  const w = setup('<article><p>'+ 'Original '.repeat(40) +'</p><p>'+ 'Next '.repeat(40) +'</p></article>');
  const snap=w.InkportDetector.snapshot(w.InkportDetector.blocks()), segments=w.InkportParagraphs.build(snap), overlay=w.InkportOverlay(segments);
  overlay.add({...segments[0],runs:[{text:'Translated '.repeat(80),marks:[]}]}); await new Promise(r=>setTimeout(r,40)); assert.ok(snap.valid());
  overlay.settings({visible:false}); await new Promise(r=>setTimeout(r,40));
  for(const node of w.document.querySelectorAll('[data-inkport=overlay],[data-inkport=spacer]')) assert.equal(w.getComputedStyle(node).display,'none');
  overlay.close(); assert.equal(w.document.querySelectorAll('[data-inkport]').length,0); assert.ok(snap.valid()); w.happyDOM.abort();
});
test('worker uses verified page paragraphs, emits only complete paragraphs, and rejects incomplete streams', async () => {
  const paragraphs=[{id:'p1',runs:[{text:'source',marks:[]}]},{id:'p2',runs:[{text:'second',marks:[]}]}];
  const first={id:'p1',runs:[{text:'translated',marks:[]}]};
  const h=workerHarness(async (_url, options)=> { assert.deepEqual(JSON.parse(options.body).paragraphs,paragraphs); return new Response([JSON.stringify({type:'delta',text:JSON.stringify(first)+'\n{"id":'}),JSON.stringify({type:'done'})].join('\n')+'\n'); });
  const s=h.session(); s.setRegion({text:'test',valid:true,count:1,paragraphs});
  await s.ui.send({type:'translate',requestId:'1',input:{mode:'overlay',text:'test',instructions:'translate',model:'test',paragraphs:[{id:'evil'}]}}); await tick();
  assert.equal(s.page.events.filter(e=>e.type==='paragraph').length,1); assert.equal(s.ui.events.filter(e=>e.type==='delta').length,0); assert.equal(s.ui.events.filter(e=>e.type==='done').length,0); assert.ok(s.ui.events.some(e=>e.type==='error')); s.page.close();
});

test('BR segmentation shares detector visibility, preserves consecutive visible breaks and clipped context', () => {
  const w=setup('<p>A<br hidden><span hidden><br></span><span data-inkport="x"><br></span>B<br><br>C</p>');
  const D=w.InkportDetector, P=w.InkportParagraphs, snap=D.snapshot(D.blocks());
  const segments=P.build(snap); assert.equal(segments[0].runs.map(r=>r.text).join(''),'AB\n\nC');
  const nodes=snap.blocks[0].nodes, range=w.document.createRange(); range.setStart(nodes[1],0); range.setEnd(nodes[1],1);
  const clipped=P.build(D.fromSelection({rangeCount:1,isCollapsed:false,getRangeAt:()=>range}))[0];
  assert.equal(clipped.prefix.map(r=>r.text).join(''),'A'); assert.equal(clipped.runs.map(r=>r.text).join(''),'B'); assert.equal(clipped.suffix.map(r=>r.text).join(''),'\n\nC'); w.happyDOM.abort();
});
test('indented HTML collapses layout whitespace but preserves inline spaces, BR and pre-wrap source', () => {
  const w=setup('<article><p>\n   Alpha <strong>bold</strong>\n   <i>italic</i> end\n </p><p style="white-space:pre-wrap"> A  B\n C<br>D</p></article>');
  const segments=w.InkportParagraphs.build(w.InkportDetector.snapshot(w.InkportDetector.blocks()));
  assert.equal(segments[0].runs.map(r=>r.text).join(''),'Alpha bold italic end'); assert.equal(segments[1].runs.map(r=>r.text).join(''),' A  B\n C\nD'); w.happyDOM.abort();
});
test('parser rejects inserted/removed newline groups while retaining previously accepted paragraphs', () => {
  const w=setup('<p>One</p><p>A<br><br>B</p>'), P=w.InkportParagraphs, expected=P.metadata(P.build(w.InkportDetector.snapshot(w.InkportDetector.blocks())));
  for (const text of ['AB','A\nB','A\n\n\nB']) { const accepted=[], parser=P.parser(expected,p=>accepted.push(p)); parser.push(JSON.stringify(expected[0])+'\n'); assert.throws(()=>parser.push(JSON.stringify({...expected[1],runs:[{text,marks:[]}]})+'\n')); assert.equal(accepted.length,1); }
  const parser=P.parser(expected,()=>{}); expected.forEach(record=>parser.push(JSON.stringify(record)+'\n')); assert.equal(parser.finish(),2); w.happyDOM.abort();
});
test('deterministic geometry reserves only excess, hides zero spacers, tracks position/typography and resists hostile spans', async t => {
  const w=setup('<style>span{display:none!important;color:red!important;font-size:1px!important}</style><div id="scroller" style="overflow:auto"><div id="source" style="font-size:20px;line-height:20px;color:blue"><strong><span style="display:inline!important">Original</span></strong><br>Next</div></div>');
  const element=w.document.querySelector('#source'), text=element.querySelector('span').firstChild;
  let top=40, outputHeight=20, outputReads=0;
  const range=w.document.createRange(); range.selectNodeContents(text);
  range.getBoundingClientRect=()=>({top,left:10,width:100,height:20}); range.getClientRects=()=>[{top,left:10,width:100,height:20}];
  element.getBoundingClientRect=()=>({top,left:10,width:200,height:100,right:210,bottom:top+100});
  w.document.querySelector('#scroller').getBoundingClientRect=()=>({top:0,left:0,width:300,height:500,right:300,bottom:500});
  const overlay=w.InkportOverlay([{id:'p1',element,range,displayRange:range}]); overlay.add({id:'p1',runs:[{text:'Translated',marks:['bold']}]});
  t.after(async()=>{overlay.close();await w.happyDOM.abort()});
  const box=w.document.querySelector('[data-inkport=overlay]'), spacer=w.document.querySelector('[data-inkport=spacer]'); box.getBoundingClientRect=()=>{outputReads++;return {height:outputHeight}};
  const flush=()=>new Promise(resolve=>setTimeout(resolve,35)); await flush();
  assert.equal(spacer.parentNode,element); assert.equal(spacer.previousSibling.tagName,'STRONG'); assert.equal(w.getComputedStyle(spacer).display,'none');
  const span=box.firstChild; assert.equal(w.getComputedStyle(span).display,'inline'); assert.notEqual(w.getComputedStyle(span).fontSize,'1px');
  outputHeight=80; w.dispatchEvent(new w.Event('resize')); await flush(); assert.equal(spacer.style.height,'80px'); assert.equal(w.getComputedStyle(spacer).display,'inline-block');
  overlay.settings({visible:false}); await flush(); assert.equal(w.getComputedStyle(spacer).display,'none'); assert.equal(spacer.style.height,'0px');
  overlay.settings({visible:true}); await flush(); assert.equal(spacer.style.height,'80px');
  top=140; element.style.fontSize='24px'; await flush(); assert.equal(box.style.top,'140px'); assert.equal(box.style.fontSize,'24px');
  element.style.color='rgb(255,255,255)'; await flush(); assert.match(box.style.backgroundColor,/23,\s*33,\s*37/,'light text needs a dark overlay background');
  element.style.color='rgb(0,0,0)'; await flush(); assert.match(box.style.backgroundColor,/248,\s*245,\s*236/,'dark text needs a light overlay background');
  top=180; w.document.querySelector('#scroller').dispatchEvent(new w.Event('scroll',{bubbles:true})); await flush(); assert.equal(box.style.top,'180px');
  top=200; await new Promise(resolve=>setTimeout(resolve,130)); assert.equal(box.style.top,'200px'); const reads=outputReads; await new Promise(resolve=>setTimeout(resolve,130)); assert.equal(outputReads,reads,'unchanged geometry must not trigger full layouts'); assert.equal(element.querySelector('strong span').firstChild,text); overlay.close(); assert.equal(w.document.querySelectorAll('[data-inkport]').length,0); await w.happyDOM.abort();
});

test('overlay live-patch updates rendered paragraph in place and worker forwards paragraphUpdate and replace', async () => {
  const w = setup('<article><p>Source one</p></article>');
  const snap = w.InkportDetector.snapshot(w.InkportDetector.blocks());
  const segments = w.InkportParagraphs.build(snap);
  const overlay = w.InkportOverlay(segments);
  overlay.add({ id: 'p1', runs: [{ text: 'Mang theo 洛珈', marks: [] }] });
  assert.equal(w.document.querySelector('[data-inkport=overlay]').textContent, 'Mang theo 洛珈');
  overlay.update({ id: 'p1', runs: [{ text: 'Mang theo Lạc Già', marks: [] }] });
  assert.equal(w.document.querySelector('[data-inkport=overlay]').textContent, 'Mang theo Lạc Già');
  overlay.close(); w.happyDOM.abort();

  const paragraphs = [{ id: 'p1', runs: [{ text: 'Source one', marks: [] }] }];
  const first = { id: 'p1', runs: [{ text: 'Mang theo 洛珈', marks: [] }] };
  const fixed = { id: 'p1', runs: [{ text: 'Mang theo Lạc Già', marks: [] }] };
  const h = workerHarness(async () => new Response([
    JSON.stringify({ type: 'delta', text: JSON.stringify(first) + '\n' }),
    JSON.stringify({ type: 'paragraphUpdate', paragraph: fixed }),
    JSON.stringify({ type: 'done' })
  ].join('\n') + '\n'));
  const s = h.session(); s.setRegion({ text: 'Source one', valid: true, count: 1, paragraphs });
  await s.ui.send({ type: 'translate', requestId: '1', input: { mode: 'overlay', text: 'Source one', instructions: 'translate', model: 'test' } });
  await tick();
  const pagePatch = s.page.events.find(e => e.type === 'paragraphUpdate');
  assert.equal(pagePatch?.paragraph?.runs?.[0]?.text, 'Mang theo Lạc Già');
  assert.ok(s.ui.events.some(e => e.type === 'done'));
  s.page.close();
});
