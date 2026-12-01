import test from 'node:test';
import assert from 'node:assert/strict';
import { workerHarness, tick } from './worker-harness.mjs';
const message=(h,value)=>new Promise(resolve=>h.handlers.message(value,{id:h.id,url:h.chrome.runtime.getURL('options.html')},resolve));
test('Tùy chọn kiểm trạng thái không lộ khóa; quên khóa giữ prompt và chặn yêu cầu mới', async()=>{
  const h=workerHarness();h.storage.prompts={Truyện:'Dịch nguyên văn'};
  const result=await message(h,{type:'pairingStatus'});assert.equal(result.paired,true);assert.equal(JSON.stringify(result).includes('secret-key'),false);
  await message(h,{type:'forgetPairing'});assert.equal(h.storage.pairingKey,undefined);assert.deepEqual(h.storage.prompts,{Truyện:'Dịch nguyên văn'});
  assert.equal((await message(h,{type:'pairingStatus'})).paired,false);
  const s=h.session();await s.ui.send({type:'status'});assert.equal(s.ui.events.at(-1).type,'error');s.ui.close();
});
test('Quên khóa trong khi pair trả muộn không lưu lại khóa', async()=>{
  let release,entered;const ready=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
  const h=workerHarness(async()=>{entered();await gate;return Response.json({key:'LATE-KEY'});});
  const pairing=message(h,{type:'pair',code:'code'});await ready;await message(h,{type:'forgetPairing'});release();const result=await pairing;
  assert.ok(result.error);assert.equal(h.storage.pairingKey,undefined);
});
test('localPing phát hiện chương trình nền đang chạy hoặc chưa chạy', async()=>{
  const up=workerHarness(async()=>new Response('',{status:401}));
  assert.equal((await message(up,{type:'localPing'})).running,true);
  const down=workerHarness(async()=>{throw Error('ECONNREFUSED');});
  assert.equal((await message(down,{type:'localPing'})).running,false);
});
