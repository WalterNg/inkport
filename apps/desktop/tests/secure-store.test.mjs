import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SecureStore } from '../src/main/secure-store.mjs';
import { createPrototype } from '../../../packages/backend/server.mjs';
import { ChatGPTConnection } from '../../../packages/backend/auth.mjs';

export function testCrypto() {
  const key = randomBytes(32);
  return { isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async value => { const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv); return Buffer.concat([iv, cipher.update(value), cipher.final(), cipher.getAuthTag()]); },
    decryptStringAsync: async value => { const cipher = createDecipheriv('aes-256-gcm', key, value.subarray(0,12)); cipher.setAuthTag(value.subarray(-16)); return { result: Buffer.concat([cipher.update(value.subarray(12,-16)), cipher.final()]).toString(), shouldReEncrypt: false }; } };
}
const profile = { access_token: 'PRIVATE-ACCESS', refresh_token: 'PRIVATE-REFRESH', client_id: 'client', scopes: ['chatgpt.tokens.use.direct'], expires_at: 0 };
async function directory(t) { const dir = await mkdtemp(join(tmpdir(),'inkport-secure-')); t.after(() => rm(dir,{recursive:true,force:true})); return dir; }
test('Kho phiên mã hóa nguyên tử: lưu/đọc/xóa async, không tạo file plaintext hoặc tmp dư', async t => {
  const dir = await directory(t), crypto = testCrypto(), store = new SecureStore(dir,crypto);
  assert.equal(await store.read(), null);
  await store.save(profile); const bytes = await readFile(store.path);
  assert.equal(bytes.includes(Buffer.from('PRIVATE')), false);
  assert.deepEqual(await new SecureStore(dir,crypto).read(),profile);
  assert.deepEqual(await readdir(dir),['session.enc']);
  await store.remove(); assert.equal(await store.read(),null);
});
test('Kho khóa lỗi hoặc ciphertext hỏng dừng an toàn, giữ file trước và không ghi plaintext', async t => {
  const dir = await directory(t), crypto = testCrypto(), store = new SecureStore(dir,crypto);
  await store.save(profile); const previous = await readFile(store.path);
  crypto.isAsyncEncryptionAvailable = async () => false;
  await assert.rejects(store.save(profile), /không được lưu dạng văn bản/);
  await assert.rejects(store.read(), /kho khóa/);
  assert.deepEqual(await readFile(store.path),previous);
  await store.remove(); assert.deepEqual(await readdir(dir),[]);
  crypto.isAsyncEncryptionAvailable = async () => true;
  crypto.encryptStringAsync = async () => { throw Error('SECRET FAILURE'); };
  await assert.rejects(store.save(profile), error => !error.message.includes('SECRET'));
  assert.deepEqual(await readdir(dir),[]);
  await writeFile(store.path,'corrupt'); await assert.rejects(store.read(),/kho khóa/);
});
test('Khởi động lại từ kho mã hóa gia hạn được, backend không lưu connection.json', async t => {
  const dir = await directory(t), crypto = testCrypto();
  const connection = new ChatGPTConnection({ dataDir:dir, profileStore:new SecureStore(dir,crypto), redirectUri:'http://127.0.0.1:1455/auth/callback' });
  await connection.init(); await connection.save('connection.json',profile);
  let calls=0;
  const restored = new ChatGPTConnection({ dataDir:dir, profileStore:new SecureStore(dir,crypto), request:async () => { calls++; return Response.json({access_token:'ROTATED',refresh_token:'ROTATED-REFRESH',token_type:'Bearer',expires_in:3600}); } });
  await restored.init(); assert.equal((await restored.sessionStatus()).expired,false); assert.equal(calls,1);
  assert.equal((await new SecureStore(dir,crypto).read()).refresh_token,'ROTATED-REFRESH');
  assert.equal((await readdir(dir)).includes('connection.json'),false);
});

test('Thoát/mở lại companion giữ phiên mã hóa, khóa ghép và tự gia hạn qua cùng bridge', async t => {
  const dir=await directory(t),crypto=testCrypto();
  const first=await createPrototype({port:0,dataDir:dir,profileStore:new SecureStore(dir,crypto),companion:true});
  await first.connection.save('connection.json',profile);
  const id='a'.repeat(32),code=first.extension.createCode().code;
  const response=await fetch(first.origin+'/extension/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({extensionId:id,code})});const {key}=await response.json();
  await first.stop();let refresh=0;
  const second=await createPrototype({port:0,dataDir:dir,profileStore:new SecureStore(dir,crypto),companion:true,request:async()=>{refresh++;return Response.json({access_token:'ROTATED',refresh_token:'ROTATED-REFRESH',token_type:'Bearer',expires_in:3600});}});t.after(()=>second.stop());
  const status=await fetch(second.origin+'/extension/status',{headers:{'X-Inkport-Extension-Id':id,Authorization:`Bearer ${key}`}});assert.equal(status.status,200);assert.equal((await status.json()).enabled,true);assert.equal(refresh,1);
  assert.equal((await readdir(dir)).includes('connection.json'),false);assert.equal((await new SecureStore(dir,crypto).read()).refresh_token,'ROTATED-REFRESH');
});
