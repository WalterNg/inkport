import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPrototype } from './server.mjs';
import { ExtensionBridge } from './extension-bridge.mjs';

const id = 'a'.repeat(32), otherId = 'b'.repeat(32);
const text = '夜色渐深，林安推开书房的门。';
async function start(t, provider) {
  const dataDir = await mkdtemp(join(tmpdir(), 'inkport-bridge-'));
  const calls = [];
  const app = await createPrototype({ port: 0, dataDir, request: async (url, options) => {
    calls.push({ url, options });
    if (provider) return provider(url, options);
    if (url.endsWith('/models')) return Response.json({ models: [{ slug: 'test-model', display_name: 'Test model', visibility: 'list' }] });
    return new Response('data: {"type":"response.output_text.delta","delta":"Đêm dần khuya."}\n\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":10,"output_tokens":5}}}\n\n');
  } });
  app.connection.profile = { access_token: 'fake-oauth-token', scopes: ['chatgpt.tokens.use.direct'], expires_at: Date.now() + 600000 };
  t.after(async () => { app.server.closeAllConnections(); await new Promise(resolve => app.server.close(resolve)); await rm(dataDir, { recursive: true, force: true }); });
  const home = await fetch(app.origin);
  const cookie = home.headers.get('set-cookie').split(';')[0];
  const local = { cookie, origin: app.origin, 'Content-Type': 'application/json' };
  const code = async () => {
    const r = await fetch(app.origin + '/api/extension-code', { method: 'POST', headers: local, body: '{}' });
    assert.equal(r.status, 200); return (await r.json()).code;
  };
  const pair = async value => {
    const r = await fetch(app.origin + '/extension/pair', { method: 'POST', headers: { origin: `chrome-extension://${id}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ code: value ?? await code(), extensionId: id }) });
    return { response: r, data: await r.json() };
  };
  return { ...app, dataDir, calls, cookie, local, code, pair };
}
function extensionHeaders(key, overrides = {}) { return { Authorization: `Bearer ${key}`, 'X-Inkport-Extension-Id': id, origin: `chrome-extension://${id}`, 'Content-Type': 'application/json', ...overrides }; }

test('Mã ghép yêu cầu cookie + Origin; không mở API cookie cho extension', async t => {
  const app = await start(t);
  for (const headers of [{ origin: app.origin }, { cookie: app.cookie, origin: 'https://attacker.invalid' }, { cookie: app.cookie, origin: `chrome-extension://${id}` }]) {
    const r = await fetch(app.origin + '/api/extension-code', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 403);
  }
  const oldApi = await fetch(app.origin + '/api/translate', { method: 'POST', headers: extensionHeaders('anything'), body: JSON.stringify({ text, instructions: 'Dịch', model: 'test-model' }) });
  assert.equal(oldApi.status, 403); assert.equal(app.calls.length, 0);
});

test('Ghép một lần, khóa chỉ trả lúc ghép; hash được lưu, status không lộ token', async t => {
  const app = await start(t), code = await app.code();
  const { response, data } = await app.pair(code);
  assert.equal(response.status, 200); assert.ok(data.key.length > 40);
  const replay = await app.pair(code); assert.equal(replay.response.status, 403);
  const r = await fetch(app.origin + '/extension/status', { headers: extensionHeaders(data.key) });
  assert.equal(r.status, 200); assert.equal(r.headers.get('access-control-allow-origin'), `chrome-extension://${id}`);
  const status = await r.json(); assert.equal(status.enabled, true);
  assert.equal(JSON.stringify(status).includes('fake-oauth-token'), false); assert.equal(JSON.stringify(status).includes(data.key), false);
  const file = await readFile(join(app.dataDir, 'extension-pair.json'), 'utf8');
  assert.equal(file.includes(data.key), false); assert.equal(JSON.parse(file).extensionId, id);
  const restored = new ExtensionBridge(app.connection); await restored.init();
  const lowerCaseHeaders = Object.fromEntries(Object.entries(extensionHeaders(data.key)).map(([k, v]) => [k.toLowerCase(), v]));
  assert.equal(restored.authorize({ headers: lowerCaseHeaders }), id);
});

test('Khóa sai, ID khác, Origin website và preflight từ website đều bị chặn', async t => {
  const app = await start(t), { data } = await app.pair();
  const cases = [extensionHeaders('wrong'), extensionHeaders(data.key, { 'X-Inkport-Extension-Id': otherId, origin: `chrome-extension://${otherId}` }), extensionHeaders(data.key, { origin: 'https://attacker.invalid' }), {}];
  for (const headers of cases) {
    const r = await fetch(app.origin + '/extension/status', { headers });
    assert.ok([401, 403].includes(r.status)); assert.equal(r.headers.get('access-control-allow-origin'), null);
  }
  const cors = await fetch(app.origin + '/extension/translate', { method: 'OPTIONS', headers: { origin: 'https://attacker.invalid' } });
  assert.equal(cors.status, 403);
  const allowed = await fetch(app.origin + '/extension/translate', { method: 'OPTIONS', headers: { origin: `chrome-extension://${id}` } });
  assert.equal(allowed.status, 204); assert.equal(allowed.headers.get('access-control-allow-origin'), `chrome-extension://${id}`);
});

test('Hết hạn mã và quá số lần thử phải dừng; ghép lại thu hồi khóa cũ', async t => {
  const app = await start(t);
  const value = await app.code(); app.extension.pendingCode.expiresAt = 0;
  assert.equal((await app.pair(value)).response.status, 403);
  const valid = await app.code();
  for (let i = 0; i < 5; i++) assert.equal((await app.pair('wrong')).response.status, 403);
  assert.equal((await app.pair(valid)).response.status, 403);
  const first = await app.pair(), second = await app.pair();
  const old = await fetch(app.origin + '/extension/status', { headers: extensionHeaders(first.data.key) });
  assert.equal(old.status, 401);
  const current = await fetch(app.origin + '/extension/status', { headers: extensionHeaders(second.data.key) }); assert.equal(current.status, 200);
});

test('Dịch qua bridge giữ đúng input/prompt, NDJSON hoàn tất; lỗi quyền/độ dài không gọi dịch', async t => {
  const app = await start(t), { data } = await app.pair();
  const headers = extensionHeaders(data.key), payload = { text, instructions: 'Chỉ dịch, tên Lâm An.', model: 'test-model' };
  const models = await fetch(app.origin + '/extension/models', { headers });
  assert.equal((await models.json()).models[0].slug, 'test-model');
  const response = await fetch(app.origin + '/extension/translate', { method: 'POST', headers, body: JSON.stringify(payload) });
  const events = (await response.text()).trim().split('\n').map(JSON.parse);
  assert.deepEqual(events.map(e => e.type), ['delta', 'done']);
  const sent = JSON.parse(app.calls.at(-1).options.body);
  assert.ok(sent.instructions.includes(payload.instructions)); assert.match(sent.instructions, /<<<PLAN>>>/); assert.equal(sent.input[0].content, text);
  assert.equal(sent.store, false); assert.equal(sent.stream, true);
  const count = app.calls.length;
  const tooLong = await fetch(app.origin + '/extension/translate', { method: 'POST', headers, body: JSON.stringify({ ...payload, text: '中'.repeat(30001) }) });
  assert.equal(tooLong.status, 400);
  app.connection.profile.expires_at = 0;
  const expired = await fetch(app.origin + '/extension/translate', { method: 'POST', headers, body: JSON.stringify(payload) });
  assert.equal(expired.status, 401); assert.equal(app.calls.length, count);
});

test('Hủy kết nối extension hủy yêu cầu upstream và bỏ trạng thái busy', async t => {
  let sawAbort;
  const aborted = new Promise(resolve => { sawAbort = resolve; });
  const app = await start(t, async (_url, options) => new Response(new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode('data: {"type":"response.output_text.delta","delta":"Đang dịch"}\n\n'));
      options.signal.addEventListener('abort', () => { c.error(new Error('aborted')); sawAbort(); }, { once: true });
    }
  })));
  const { data } = await app.pair();
  const controller = new AbortController();
  const response = await fetch(app.origin + '/extension/translate', { method: 'POST', headers: extensionHeaders(data.key), signal: controller.signal,
    body: JSON.stringify({ text, instructions: 'Dịch', model: 'test' }) });
  const reader = response.body.getReader(); await reader.read(); controller.abort();
  await Promise.race([aborted, new Promise((_, reject) => setTimeout(() => reject(Error('Không hủy upstream')), 1500))]);
  await new Promise(resolve => setImmediate(resolve)); assert.equal(app.connection.busy, false);
});

test('overlay validates source separately from bounded metadata and adds protocol once while keeping model', async t => {
  const {validateTranslation, serveTranslation} = await import('./extension-bridge.mjs');
  const {EventEmitter} = await import('node:events');
  const input = {text:'中'.repeat(30000), instructions:'Dịch', model:'chosen', mode:'overlay', paragraphs:[{id:'p1',runs:[{text:'中'.repeat(30000),marks:['bold']}]}]};
  assert.doesNotThrow(()=>validateTranslation(input));
  assert.throws(()=>validateTranslation({...input,text:'x'}));
  assert.throws(()=>validateTranslation({...input,paragraphs:[{id:'p2',runs:input.paragraphs[0].runs}]}));
  assert.throws(()=>validateTranslation({...input,paragraphs:[{id:'p1',runs:[{text:input.text,marks:['html']}]}]}));
  const response = new EventEmitter(); Object.assign(response,{destroyed:false,headersSent:false,writeHead(){this.headersSent=true},flushHeaders(){},write(){},end(){}});
  let calls=0; const connection={sessionAbort:new AbortController(),ensureSession:async()=>{},translate:async(request, onEvent)=>{ calls++; assert.equal(request.model,'chosen'); assert.match(request.instructions,/OVERLAY PROTOCOL/); assert.equal(request.instructions.split('OVERLAY PROTOCOL').length,2); assert.ok(request.text.startsWith('[p1] ')); assert.equal(request.text.length, 30005); onEvent({type:'delta',text:'<<<PLAN>>>\n- Test\n<<<END_PLAN>>>\n<<<TRANSLATION>>>\n[p1] Đã dịch'}); onEvent({type:'done'}); }};
  await serveTranslation(response,connection,input); assert.equal(calls,1);
});
