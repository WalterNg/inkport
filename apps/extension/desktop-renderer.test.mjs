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

test('Trang chủ lấy tiến độ/email thật, không đánh dấu hoàn tất khi phiên lỗi và mở được hướng dẫn', async t => {
 const w = new Window(); t.after(() => w.happyDOM.abort()); w.document.body.innerHTML = html; w.setInterval = () => 1;
 let state = { ready:true, connected:true, enabled:true, paired:true, email:'reader@example.test', startup:true };
 w.inkport = { status:async () => state }; w.eval(source); await tick(); const $ = id => w.document.getElementById(id);
 assert.equal($('setup-progress').value,2); assert.match($('setup-count').textContent,/2\/2/);
 assert.match($('status').textContent,/reader@example.test/); assert.equal($('connect').textContent,'Đổi tài khoản');
 assert.equal($('manage-extension').textContent,'Quản lý extension'); assert.equal($('startup').checked,true);
 $('open-extension').click(); assert.equal($('extension-help').hidden,false); assert.equal($('open-extension').getAttribute('aria-expanded'),'true');
 $('manage-extension').click(); assert.equal($('pairing-panel').hidden,false);
 state = { ...state, expired:true }; await w.eval('refreshStatus()'); assert.equal($('setup-progress').value,1);
 state = { ready:false, error:'Cổng 1455 đang bận', startup:false }; await w.eval('refreshStatus()');
 assert.equal($('setup-progress').value,0); assert.equal($('connect').disabled,true); assert.equal($('pair').disabled,true);
 assert.match($('backend-description').textContent,/1455/); assert.equal($('resetSession').hidden,false);
});

test('Polling không mở lại nút đang chạy; logout/unpair bị khóa lại sau kết quả và startup phản ánh OS', async t => {
 const w = new Window(); t.after(() => w.happyDOM.abort()); w.document.body.innerHTML=html; w.setInterval=()=>1;
 let state={ready:true, connected:true, enabled:true, paired:true, startup:false}, complete;
 w.inkport={status:async()=>state, logout:()=>new Promise(resolve=>{complete=()=>{state={...state, connected:false};resolve({});};}), unpair:async()=>{state={...state,paired:false};return{};}, startup:async enabled=>{state={...state,startup:enabled};return {enabled};}};
 w.eval(source); await tick(); const $=id=>w.document.getElementById(id);
 $('logout').click(); await w.eval('refreshStatus()'); assert.equal($('logout').disabled,true);
 complete(); await tick(); assert.equal($('logout').disabled,true);
 $('manage-extension').click(); $('unpair').click(); await tick(); assert.equal($('unpair').disabled,true);
 $('startup').checked=true; await $('startup').onchange({target:$('startup')}); assert.equal($('startup').checked,true); assert.equal($('startup').disabled,false);
});

test('Lỗi polling không bị finally che; nút cửa sổ giữ thông báo và mã đã dùng/hết hạn bị xóa', async t => {
 const w=new Window();t.after(()=>w.happyDOM.abort());w.document.body.innerHTML=html;w.setInterval=()=>1;
 let fail=false,state={ready:true,connected:true,enabled:true,paired:false,startup:false},minimized=0,hidden=0;
 w.inkport={status:async()=>{if(fail)throw Error('Mất IPC');return state;},retry:async()=>({}),minimize:async()=>{minimized++;},hide:async()=>{hidden++;},pair:async()=>{state={...state,pendingPairing:true};return{code:'CODE',expiresAt:Date.now()+10000};}};
 w.eval(source);await tick();const $=id=>w.document.getElementById(id);
 $('notice').textContent='Chưa xác nhận thu hồi phiên từ xa.';
 $('minimize').click();await tick();$('hide').click();await tick();assert.equal(minimized,1);assert.equal(hidden,1);assert.match($('notice').textContent,/thu hồi/);
 $('pair').click();await tick();assert.equal($('code').textContent,'CODE');
 state={...state,paired:true,pendingPairing:false};await w.eval('refreshStatus()');assert.equal($('code').textContent,'');
 fail=true;$('retry').click();await tick();assert.match($('status').textContent,/Mất IPC/);assert.equal($('connect').disabled,true);assert.equal($('account-indicator').classList.contains('complete'),false);
});

test('Kết quả polling từ trước lúc tạo mã không xóa mã mới; hết hạn được xóa', async t => {
 const w=new Window();t.after(()=>w.happyDOM.abort());w.document.body.innerHTML=html;w.setInterval=()=>1;
 let state={ready:true,connected:false,paired:false,startup:false},finishPoll,slow=false,expired=false;
 w.inkport={status:async()=>{if(slow)return new Promise(resolve=>finishPoll=()=>resolve({...state,pendingPairing:false}));return state;},pair:async()=>{state={...state,pendingPairing:true};return{code:'NEW-CODE',expiresAt:Date.now()+(expired?-1:600000)};}};
 w.eval(source);await tick();const $=id=>w.document.getElementById(id);
 slow=true;const polling=w.eval('refreshStatus()');$('pair').click();await tick();assert.equal($('code').textContent,'NEW-CODE');
 finishPoll();await polling;assert.equal($('code').textContent,'NEW-CODE');
 slow=false;await w.eval('refreshStatus()');assert.equal($('code').textContent,'NEW-CODE');
 expired=true;$('pair').click();await tick();assert.equal($('code').textContent,'');
});
