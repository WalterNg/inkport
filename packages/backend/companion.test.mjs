import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { ChatGPTConnection } from './auth.mjs';
import { createPrototype } from './server.mjs';
const gate=()=>{let release;return {promise:new Promise(r=>release=r),release:()=>release()};};
const direct='chatgpt.tokens.use.direct';
const profile=()=>({access_token:'PRIVATE',refresh_token:'PRIVATE-REFRESH',client_id:'client',identity:{subject:'user'},scopes:[direct],expires_at:0});
const tokens=()=>({access_token:'ROTATED',refresh_token:'ROTATED-REFRESH',token_type:'Bearer',expires_in:3600});
async function directory(t){const dir=await mkdtemp(join(tmpdir(),'inkport-companion-'));t.after(()=>rm(dir,{recursive:true,force:true}));return dir;}
async function connection(t,request){const c=new ChatGPTConnection({dataDir:await directory(t),request,redirectUri:'http://127.0.0.1:1455/auth/callback'});await c.init();c.profile=profile();return c;}
test('Logout khi refresh trả muộn không ghi hoặc khôi phục token; remote revoke chưa xác nhận được báo rõ', async t=>{
  const entered=gate(),release=gate();
  const c=await connection(t,async url=>{if(url.endsWith('/oauth/token')){entered.release();await release.promise;return Response.json(tokens());}throw Error('offline');});
  await c.save('connection.json',c.profile);
  const refreshing=c.ensureSession();const rejected=assert.rejects(refreshing,/Phiên đã bị hủy/);await entered.promise;
  const result=await c.logout();assert.equal(result.localCleared,true);assert.equal(result.remoteRevoked,false);assert.match(result.message,/Chưa xác nhận/);
  release.release();await rejected;assert.equal(c.profile,null);assert.equal(c.refreshCandidate,null);assert.equal(await c.read('connection.json'),null);
});
test('Logout nối sau write đang chạy, remove chạy cuối cùng và profile không phục hồi', async t=>{
  const entered=gate(),release=gate();let saved=null;
  const c=await connection(t,async url=>url.endsWith('/oauth/token')?Response.json(tokens()):Response.json({}));
  c.profileStore={read:async()=>saved,save:async value=>{entered.release();await release.promise;saved=value;},remove:async()=>{saved=null;}};
  const refreshing=c.ensureSession();const rejected=assert.rejects(refreshing,/Phiên đã bị hủy/);await entered.promise;
  const logout=c.logout();release.release();await Promise.all([rejected,logout]);assert.equal(saved,null);assert.equal(c.profile,null);
});
test('Logout khi callback đang đổi code không phục hồi token; callback cũ bị vô hiệu', async t=>{
  const entered=gate(),release=gate();const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  let nonce;
  const jwt=()=>{const a=Buffer.from(JSON.stringify({alg:'RS256',kid:'test'})).toString('base64url');const b=Buffer.from(JSON.stringify({iss:'https://auth.openai.com',aud:'client',sub:'user',nonce,exp:Date.now()/1000+600})).toString('base64url');return `${a}.${b}.${sign('RSA-SHA256',Buffer.from(`${a}.${b}`),privateKey).toString('base64url')}`;};
  const c=await connection(t,async url=>{if(url.endsWith('/oauth/token')){entered.release();await release.promise;return Response.json({...tokens(),id_token:jwt(),scope:direct});}if(url.endsWith('/jwks.json'))return Response.json({keys:[{...publicKey.export({format:'jwk'}),kid:'test'}]});throw Error('offline');});
  c.profile.expires_at=Date.now()+3600000;c.begin();nonce=c.pending.nonce;const params=new URLSearchParams({state:c.pending.state,code:'code'});
  const callback=c.callback(params);const rejected=assert.rejects(callback,/Phiên đã bị hủy/);await entered.promise;await c.logout();release.release();await rejected;
  assert.equal(c.profile,null);assert.equal(await c.read('connection.json'),null);await assert.rejects(c.callback(params),/state/);
});
test('Revoke chỉ dùng endpoint issuer discovery tin cậy, xóa local trước khi gọi và không lộ token', async t=>{
  let c,called=0;
  c=await connection(t,async (url,options)=>{if(url.endsWith('openid-configuration'))return Response.json({issuer:'https://auth.openai.com',revocation_endpoint:'https://auth.openai.com/oauth/revoke'});called++;assert.equal(c.profile,null);assert.equal(await c.read('connection.json'),null);assert.equal(options.body.get('token'),'PRIVATE-REFRESH');return new Response(null,{status:200});});
  await c.save('connection.json',c.profile);const result=await c.logout();assert.equal(result.remoteRevoked,true);assert.equal(called,1);assert.equal(JSON.stringify(result).includes('PRIVATE'),false);
  c.profile=profile();c.request=async()=>Response.json({issuer:'https://auth.openai.com',revocation_endpoint:'https://attacker.invalid/revoke'});const unsafe=await c.logout();assert.equal(unsafe.remoteRevoked,false);
});
test('Companion chỉ phục vụ callback/bridge, Host vẫn bị chặn; cổng bận không động process lạ', async t=>{
  const dir=await directory(t);const app=await createPrototype({port:0,dataDir:dir,companion:true});t.after(()=>app.stop());
  for(const path of ['/','/api/status','/api/connect','/demo/chapter','/app.js'])assert.equal((await fetch(app.origin+path)).status,404);
  const callback=await fetch(app.origin+'/auth/callback?state=bad&code=PRIVATE');assert.equal(callback.status,200);assert.equal((await callback.text()).includes('PRIVATE'),false);assert.equal(callback.headers.get('location'),null);
  const wrong=await new Promise((resolve,reject)=>{http.get(app.origin,{headers:{host:'attacker.invalid'}},r=>{r.resume();resolve(r.statusCode);}).on('error',reject);});assert.equal(wrong,403);
  await assert.rejects(createPrototype({port:app.server.address().port,dataDir:await directory(t),companion:true}),{code:'EADDRINUSE'});
  assert.equal((await fetch(app.origin)).status,404);
});
test('Hủy ghép khi refresh đang chạy hủy dịch; khóa cũ và mã chờ mất hiệu lực; thoát đóng server', async t=>{
  const entered=gate(),release=gate();let inference=0;
  const app=await createPrototype({port:0,dataDir:await directory(t),companion:true,request:async url=>{if(url.endsWith('/oauth/token')){entered.release();await release.promise;return Response.json(tokens());}inference++;throw Error('không gọi');}});
  t.after(()=>app.stop());app.connection.profile=profile();
  const id='a'.repeat(32),code=app.extension.createCode().code;
  const pair=await fetch(app.origin+'/extension/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({extensionId:id,code})});const {key}=await pair.json();
  const headers={'X-Inkport-Extension-Id':id,Authorization:`Bearer ${key}`,'Content-Type':'application/json'};
  const translating=fetch(app.origin+'/extension/translate',{method:'POST',headers,body:JSON.stringify({text:'中文',instructions:'Dịch',model:'test'})});
  await entered.promise;app.extension.createCode();await app.extension.unpair();release.release();const response=await translating;assert.equal(response.status,500);assert.equal(inference,0);assert.equal(app.extension.pendingCode,null);
  assert.equal((await fetch(app.origin+'/extension/status',{headers})).status,401);
  await app.stop();await assert.rejects(fetch(app.origin+'/extension/status',{headers}));assert.equal(await app.connection.read('extension-pair.json'),null);
});
test('Pair write đang chạy rồi hủy ghép không phục hồi khóa từ kết quả muộn', async t=>{
  const app=await createPrototype({port:0,dataDir:await directory(t),companion:true});t.after(()=>app.stop());
  const entered=gate(),release=gate(),save=app.connection.save.bind(app.connection);app.connection.save=async(...args)=>{if(args[0]==='extension-pair.json'){entered.release();await release.promise;}return save(...args);};
  const code=app.extension.createCode().code;const pairing=fetch(app.origin+'/extension/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({extensionId:'a'.repeat(32),code})});
  await entered.promise;const unpair=app.extension.unpair();release.release();await unpair;assert.equal((await pairing).status,401);assert.equal(app.extension.paired,null);assert.equal(await app.connection.read('extension-pair.json'),null);
});

test('Logout hủy stream đang chạy và không phát done từ phiên đã xóa', async t=>{
  const entered=gate();let aborted=false;
  const c=await connection(t,async(url,options)=>{
    if(!url.endsWith('/responses'))throw Error('offline');
    return new Response(new ReadableStream({start(controller){
      controller.enqueue(new TextEncoder().encode('data: {"type":"response.output_text.delta","delta":"Một phần"}\n\n'));
      options.signal.addEventListener('abort',()=>{aborted=true;controller.error(new DOMException('Đã hủy','AbortError'));},{once:true});
      entered.release();
    }}));
  });
  c.profile.expires_at=Date.now()+3600000;const events=[];
  const running=c.translate({text:'中文',instructions:'Dịch',model:'test'},event=>events.push(event));
  const rejected=assert.rejects(running);await entered.promise;await c.logout();await rejected;
  assert.equal(aborted,true);assert.equal(events.some(event=>event.type==='done'),false);assert.equal(c.profile,null);assert.equal(c.busy,false);
});
test('Hủy ghép hủy upstream sau delta, kết thúc stream bằng lỗi và khóa cũ bị chặn', async t=>{
  const entered=gate();let aborted=false;
  const app=await createPrototype({port:0,dataDir:await directory(t),companion:true,request:async(_url,options)=>new Response(new ReadableStream({start(controller){
    controller.enqueue(new TextEncoder().encode('data: {"type":"response.output_text.delta","delta":"Một phần"}\n\n'));
    options.signal.addEventListener('abort',()=>{aborted=true;controller.error(new DOMException('Đã hủy','AbortError'));},{once:true});entered.release();
  }}))});t.after(()=>app.stop());app.connection.profile={...profile(),expires_at:Date.now()+3600000};
  const id='a'.repeat(32),code=app.extension.createCode().code;
  const pairing=await fetch(app.origin+'/extension/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({extensionId:id,code})});const {key}=await pairing.json();
  const headers={'X-Inkport-Extension-Id':id,Authorization:`Bearer ${key}`,'Content-Type':'application/json'};
  const response=await fetch(app.origin+'/extension/translate',{method:'POST',headers,body:JSON.stringify({text:'中文',instructions:'Dịch',model:'test'})});
  await entered.promise;await app.extension.unpair();const body=await response.text();assert.equal(aborted,true);assert.match(body,/"type":"error"/);assert.equal(body.includes('"type":"done"'),false);
  assert.equal((await fetch(app.origin+'/extension/status',{headers})).status,401);
});
test('Khởi động companion sau lần chạy không thoát sạch giữ đúng khóa đã ghép', async t=>{
  const dir=await directory(t);const first=await createPrototype({port:0,dataDir:dir,companion:true});
  const id='a'.repeat(32),code=first.extension.createCode().code;
  const response=await fetch(first.origin+'/extension/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({extensionId:id,code})});const {key}=await response.json();
  first.server.closeAllConnections();await new Promise(resolve=>first.server.close(resolve));
  const second=await createPrototype({port:0,dataDir:dir,companion:true});t.after(()=>second.stop());
  assert.equal((await fetch(second.origin+'/extension/status',{headers:{'X-Inkport-Extension-Id':id,Authorization:`Bearer ${key}`}})).status,200);
});

test('Body HTTP trả muộn sau logout không được dùng phiên đăng nhập mới để dịch', async t=>{
  let inference=0;const authorized=gate();
  const app=await createPrototype({port:0,dataDir:await directory(t),companion:true,request:async url=>{if(url.endsWith('/responses'))inference++;return Response.json({});}});t.after(()=>app.stop());
  const id='a'.repeat(32),code=app.extension.createCode().code;
  const pairing=await fetch(app.origin+'/extension/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({extensionId:id,code})});const {key}=await pairing.json();
  app.connection.profile={...profile(),expires_at:Date.now()+3600000};
  const authorize=app.extension.authorize.bind(app.extension);app.extension.authorize=(...args)=>{const result=authorize(...args);authorized.release();return result;};
  let request;const received=new Promise((resolve,reject)=>{request=http.request(app.origin+'/extension/translate',{method:'POST',headers:{'X-Inkport-Extension-Id':id,Authorization:`Bearer ${key}`,'Content-Type':'application/json'}},response=>{response.resume();resolve(response.statusCode);});request.on('error',reject);request.write('{');});
  await authorized.promise;await app.connection.logout();app.connection.profile={...profile(),access_token:'NEW-ACCOUNT',expires_at:Date.now()+3600000};
  request.end('"text":"中文","instructions":"Dịch","model":"test"}');assert.equal(await received,401);assert.equal(inference,0);
});

test('Thoát sạch hủy stream đang chạy nhưng giữ khóa để mở lại dùng tiếp', async t=>{
  const entered=gate();let aborted=false;const dir=await directory(t);
  const first=await createPrototype({port:0,dataDir:dir,companion:true,request:async(_url,options)=>new Response(new ReadableStream({start(controller){
    controller.enqueue(new TextEncoder().encode('data: {"type":"response.output_text.delta","delta":"Một phần"}\n\n'));
    options.signal.addEventListener('abort',()=>{aborted=true;controller.error(new DOMException('Đã hủy','AbortError'));},{once:true});entered.release();
  }}))});first.connection.profile={...profile(),expires_at:Date.now()+3600000};
  const id='a'.repeat(32),code=first.extension.createCode().code;
  const pairing=await fetch(first.origin+'/extension/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({extensionId:id,code})});const {key}=await pairing.json();
  const headers={'X-Inkport-Extension-Id':id,Authorization:`Bearer ${key}`,'Content-Type':'application/json'};
  const response=await fetch(first.origin+'/extension/translate',{method:'POST',headers,body:JSON.stringify({text:'中文',instructions:'Dịch',model:'test'})});
  await entered.promise;const reading=response.text().catch(()=>null);await first.stop();await reading;assert.equal(aborted,true);await assert.rejects(fetch(first.origin));
  const second=await createPrototype({port:0,dataDir:dir,companion:true});t.after(()=>second.stop());
  assert.equal((await fetch(second.origin+'/extension/status',{headers})).status,200);
  await second.extension.unpair();assert.equal((await fetch(second.origin+'/extension/status',{headers})).status,401);
});
test('Thoát trong khi ghép lại đang ghi giữ khóa đã ghép trước đó, không nhận kết quả muộn', async t=>{
  const dir=await directory(t);const first=await createPrototype({port:0,dataDir:dir,companion:true});
  const id='a'.repeat(32);const pair=async code=>fetch(first.origin+'/extension/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({extensionId:id,code})});
  const old=await pair(first.extension.createCode().code);const {key}=await old.json();
  const entered=gate(),release=gate(),save=first.connection.save.bind(first.connection);let delayed=true;
  first.connection.save=async(...args)=>{if(args[0]==='extension-pair.json'&&delayed){delayed=false;entered.release();await release.promise;}return save(...args);};
  const late=pair(first.extension.createCode().code).catch(()=>null);await entered.promise;const stopping=first.stop();release.release();await Promise.all([late,stopping]);
  const second=await createPrototype({port:0,dataDir:dir,companion:true});t.after(()=>second.stop());
  assert.equal((await fetch(second.origin+'/extension/status',{headers:{'X-Inkport-Extension-Id':id,Authorization:`Bearer ${key}`}})).status,200);
});

test('Xóa phiên lỗi cho phép retry logout; không báo mất phiên trên đĩa khi delete thất bại',async t=>{
 const c=await connection(t,async()=>{throw Error('offline');});let fail=true,stored=profile();
 c.profileStore={read:async()=>stored,save:async p=>{stored=p;},remove:async()=>{if(fail)throw Error('disk');stored=null;}};
 await assert.rejects(c.logout(),/Chưa xóa được/);assert.equal(c.status().deletionPending,true);assert.ok(stored);
 fail=false;await c.logout();assert.equal(c.status().deletionPending,false);assert.equal(stored,null);
});
test('Logout dùng refresh token mới nhất nếu OAuth đã xoay nhưng lưu phiên chưa hoàn tất',async t=>{
 let revoked;
 const c=await connection(t,async(url,options)=>{
  if(url.endsWith('openid-configuration'))return Response.json({issuer:'https://auth.openai.com',revocation_endpoint:'https://auth.openai.com/revoke'});
  revoked=options.body.get('token');return new Response(null,{status:200});
 });
 c.refreshCandidate={tokens:{refresh_token:'LATEST-ROTATED'}};await c.logout();assert.equal(revoked,'LATEST-ROTATED');assert.equal(c.refreshCandidate,null);
});
test('Ghép thay khóa hủy stream của khóa trước và chặn body trả muộn của khóa cũ',async t=>{
 let inference=0,aborted=false;const entered=gate();
 const app=await createPrototype({port:0,dataDir:await directory(t),companion:true,request:async(_url,options)=>{
  inference++;return new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('data: {"type":"response.output_text.delta","delta":"Một phần"}\n\n'));options.signal.addEventListener('abort',()=>{aborted=true;controller.error(new DOMException('Hủy','AbortError'));},{once:true});entered.release();}}));
 }});t.after(()=>app.stop());app.connection.profile={...profile(),expires_at:Date.now()+3600000};
 const id='a'.repeat(32);const pair=async()=>{const response=await fetch(app.origin+'/extension/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({extensionId:id,code:app.extension.createCode().code})});return (await response.json()).key;};
 const key=await pair();const headers={'X-Inkport-Extension-Id':id,Authorization:`Bearer ${key}`,'Content-Type':'application/json'};
 const response=await fetch(app.origin+'/extension/translate',{method:'POST',headers,body:JSON.stringify({text:'中文',instructions:'Dịch',model:'test'})});await entered.promise;
 const authorized=gate(),original=app.extension.authorize.bind(app.extension);app.extension.authorize=(...args)=>{const result=original(...args);authorized.release();return result;};
 let delayed;const late=new Promise((resolve,reject)=>{delayed=http.request(app.origin+'/extension/translate',{method:'POST',headers},res=>{res.resume();resolve(res.statusCode);});delayed.on('error',reject);delayed.write('{');});await authorized.promise;
 const newKey=await pair();delayed.end('"text":"中文","instructions":"Dịch","model":"test"}');assert.equal(await late,401);
 assert.equal(aborted,true);assert.match(await response.text(),/"type":"error"/);assert.equal(inference,1);
 assert.equal((await fetch(app.origin+'/extension/status',{headers})).status,401);
 assert.equal((await fetch(app.origin+'/extension/status',{headers:{...headers,Authorization:`Bearer ${newKey}`}})).status,200);
});
test('Shutdown đợi write phiên đang chạy hoàn tất trước khi báo dừng xong',async t=>{
 const app=await createPrototype({port:0,dataDir:await directory(t),companion:true});const entered=gate(),release=gate();
 app.connection.profileStore={save:async()=>{entered.release();await release.promise;},remove:async()=>{},read:async()=>null};
 const saving=app.connection.save('connection.json',profile());await entered.promise;
 let done=false;const stopping=app.stop().then(()=>{done=true;});await new Promise(r=>setTimeout(r,10));assert.equal(done,false);release.release();await Promise.all([saving,stopping]);assert.equal(done,true);
});
