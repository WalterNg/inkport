import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';
const html=await readFile(new URL('../desktop/src/renderer/index.html',import.meta.url),'utf8');
const source=await readFile(new URL('../desktop/src/renderer/app.js',import.meta.url),'utf8');
const tick=()=>new Promise(r=>setImmediate(r));
test('Desktop hiển thị mã ghép/hạn, cho hủy mã chờ và thử xóa phiên lỗi; không nhận token',async t=>{
 const w=new Window();t.after(()=>w.happyDOM.abort());w.document.body.innerHTML=html;w.setInterval=()=>1;
 let state={ready:true,connected:false,paired:false,startup:false},cancelled=0,reset=0;
 w.inkport={status:async()=>state,pair:async()=>{state={...state,pendingPairing:true};return {code:'PAIR-VISIBLE',expiresAt:Date.now()+600000};},unpair:async()=>{cancelled++;state={...state,pendingPairing:false};return{};},resetSession:async()=>{reset++;return {message:'Đã xóa phiên'};}};
 w.eval(source);await tick();const $=id=>w.document.getElementById(id);
 $('pair').click();await tick();assert.equal($('code').textContent,'PAIR-VISIBLE');assert.match($('notice').textContent,/Mã có hiệu lực/);assert.equal($('unpair').disabled,false);
 $('unpair').click();await tick();assert.equal(cancelled,1);assert.equal($('code').textContent,'');
 state={...state,deletionPending:true};await w.eval('refreshStatus()');assert.equal($('logout').disabled,false);
 state={ready:false,error:'Kho mã hóa lỗi'};await w.eval('refreshStatus()');assert.equal($('resetSession').hidden,false);$('resetSession').click();await tick();assert.equal(reset,1);
});
