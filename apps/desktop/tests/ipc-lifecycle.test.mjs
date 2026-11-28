import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { validateCommand, bindCommands } from '../src/main/ipc.mjs';
import { installWindowLifecycle, showWindow, boundedStop } from '../src/main/lifecycle.mjs';
import { platform as macos } from '../src/main/platform/macos.mjs';
import { platform as windows } from '../src/main/platform/windows.mjs';

test('IPC chỉ nhận frame chính đúng URL; chặn lệnh và tham số ngoài allowlist', () => {
  const url='file:///app/index.html', frame={url}, contents={mainFrame:frame}, window={isDestroyed:()=>false,webContents:contents};
  const event={sender:contents,senderFrame:frame};
  validateCommand(event,window,url,'status'); validateCommand(event,window,url,'minimize'); validateCommand(event,window,url,'hide'); validateCommand(event,window,url,'startup',true);
  for(const args of [[{...event,sender:{}},'status'],[{...event,senderFrame:{url}},'status'],[event,'minimize',true],[event,'hide','https://attacker.invalid'],[event,'tokens'],[event,'status',{}],[event,'startup','true'],[event,'connect','https://attacker.invalid']]) assert.throws(()=>validateCommand(args[0],window,url,args[1],args[2]));
  frame.url='https://attacker.invalid'; assert.throws(()=>validateCommand(event,window,url,'connect'));
});
test('IPC không trả lỗi nội bộ có credential', async () => {
  let handler; const frame={url:'file:///app/index.html'}, window={isDestroyed:()=>false,webContents:{mainFrame:frame}};
  bindCommands({handle:(_name,fn)=>handler=fn},()=>window,frame.url,{status:async()=>{throw Error('secret-token');}});
  const result=await handler({sender:window.webContents,senderFrame:frame},'status');
  assert.equal(result.ok,false); assert.equal(JSON.stringify(result).includes('secret-token'),false);
});
test('Đóng cửa sổ chạy nền; mở lần hai phục hồi cửa sổ; thoát có giới hạn', async () => {
  const window=new EventEmitter(); let hidden=0,shown=0,focused=0,restored=0,prevented=0,quitting=false;
  Object.assign(window,{hide:()=>hidden++,show:()=>shown++,focus:()=>focused++,restore:()=>restored++,isMinimized:()=>true});
  installWindowLifecycle({},window,()=>quitting);
  window.emit('close',{preventDefault:()=>prevented++}); assert.equal(hidden,1); assert.equal(prevented,1);
  showWindow(window); assert.deepEqual([restored,shown,focused],[1,1,1]);
  quitting=true; window.emit('close',{preventDefault:()=>prevented++}); assert.equal(prevented,1);
  const before=Date.now();await boundedStop(()=>new Promise(()=>{}),20);assert.ok(Date.now()-before<500);
});
test('Startup chỉ thay OS khi người dùng chọn; adapters dùng tham số riêng cho từng nền tảng', () => {
  const writes=[];const app={getLoginItemSettings:()=>({openAtLogin:false}),setLoginItemSettings:value=>writes.push(value)};
  assert.equal(macos.loginSettings(app),false);assert.equal(windows.loginSettings(app),false);assert.equal(writes.length,0);
  macos.setStartup(app,true);windows.setStartup(app,false);
  assert.deepEqual(writes[0],{openAtLogin:true});assert.deepEqual(writes[1].args,['--hidden']);assert.equal(writes[1].openAtLogin,false);
});

test('Windows đọc startup cùng path/args đã ghi và phản ánh trạng thái bật',()=>{
 let settings;const app={setLoginItemSettings:value=>{settings=value;},getLoginItemSettings:options=>({openAtLogin:Boolean(settings?.openAtLogin && options?.path===settings.path && JSON.stringify(options?.args)===JSON.stringify(settings.args))})};
 windows.setStartup(app,true);assert.equal(windows.loginSettings(app),true);windows.setStartup(app,false);assert.equal(windows.loginSettings(app),false);
});
