import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, rm, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { ChatGPTConnection, verifyIdentity, readSSE } from './auth.mjs';
import { createPrototype } from './server.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', use: 'sig', alg: 'RS256' };
const clientId = 'oaiapp_test_inkport';
function jwt(nonce, extra = {}) {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: jwk.kid })).toString('base64url');
  const claims = Buffer.from(JSON.stringify({ iss: 'https://auth.openai.com', aud: clientId, sub: 'test-user', email: 'test@example.invalid', exp: Date.now() / 1000 + 600, nonce, ...extra })).toString('base64url');
  return `${header}.${claims}.${sign('RSA-SHA256', Buffer.from(`${header}.${claims}`), privateKey).toString('base64url')}`;
}
const json = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
async function fixture(t, request = fetch) {
  const dir = await mkdtemp(join(tmpdir(), 'inkport-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const connection = new ChatGPTConnection({ dataDir: dir, redirectUri: 'http://127.0.0.1:1455/auth/callback', request });
  await connection.init(); return { dir, connection };
}

test('Xác minh JWT: chữ ký, issuer, audience, nonce, thời hạn và danh tính', async () => {
  const args = { clientId, nonce: 'expected', jwks: { keys: [jwk] } };
  assert.equal((await verifyIdentity(jwt('expected'), args)).subject, 'test-user');
  for (const extra of [{ iss: 'https://attacker.invalid' }, { aud: 'wrong' }, { exp: 0 }, { nbf: Date.now() / 1000 + 600 }])
    await assert.rejects(verifyIdentity(jwt('expected', extra), args));
  await assert.rejects(verifyIdentity(jwt('wrong'), args));
  await assert.rejects(verifyIdentity(jwt('expected'), { ...args, subject: 'another-user' }));
  const token = jwt('expected');
  const parts = token.split('.');
  parts[1] = Buffer.from(JSON.stringify({ sub: 'injected' })).toString('base64url');
  await assert.rejects(verifyIdentity(parts.join('.'), args));
});

test('OAuth dùng PKCE/host ổn định; callback sai state không được đổi code', async t => {
  let requests = 0;
  const { connection, dir } = await fixture(t, async () => { requests++; throw Error('Không được gọi'); });
  const url = new URL(connection.begin());
  assert.equal(url.origin, 'https://auth.openai.com');
  assert.equal(url.searchParams.get('client_id'), 'dynamic_agent_client');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('redirect_uri'), connection.redirectUri);
  assert.match(url.searchParams.get('scope'), /chatgpt.tokens.use.direct/);
  assert.ok(url.searchParams.get('code_challenge'));
  await assert.rejects(connection.callback(new URLSearchParams({ code: 'secret-code', state: 'bad' })));
  assert.equal(requests, 0);
  const restored = new ChatGPTConnection({ dataDir: dir, redirectUri: connection.redirectUri });
  await restored.init(); assert.equal(restored.host.id, connection.host.id);
});

test('Callback thiếu client ID được cấp phải dừng trước token endpoint', async t => {
  const { connection } = await fixture(t, async () => { throw Error('Không được gọi'); });
  connection.begin();
  await assert.rejects(connection.callback(new URLSearchParams({ code: 'code', state: connection.pending.state })), /client ID/);
  assert.equal(connection.profile, null);
});

test('Đăng nhập xác minh chữ ký và scope; token chỉ lưu file 0600, status không lộ token', async t => {
  let connection, requested = [];
  ({ connection } = await fixture(t, async (url, options) => {
    requested.push(url);
    if (url.endsWith('/oauth/token')) {
      assert.equal(options.body.get('client_id'), clientId);
      assert.equal(options.body.get('redirect_uri'), connection.redirectUri);
      assert.ok(options.body.get('code_verifier'));
      return json({ id_token: jwt(connection.savedNonce), access_token: 'test-access-secret', refresh_token: 'test-refresh-secret', token_type: 'Bearer', expires_in: 600,
        scope: 'openid chatgpt.tokens.use.direct' });
    }
    return json({ keys: [jwk] });
  }));
  connection.begin(); connection.savedNonce = connection.pending.nonce;
  const pendingState = connection.pending.state;
  const status = await connection.callback(new URLSearchParams({ client_id: clientId, code: 'code', state: pendingState }));
  assert.equal(status.enabled, true);
  assert.equal(JSON.stringify(status).includes('secret'), false);
  // Mode POSIX không biểu diễn ACL Windows; companion kiểm kho mã hóa riêng.
  if (process.platform !== 'win32') assert.equal((await stat(join(connection.dataDir, 'connection.json'))).mode & 0o777, 0o600);
  // Mode POSIX không biểu diễn ACL Windows; companion kiểm kho mã hóa riêng.
  if (process.platform !== 'win32') assert.equal((await stat(connection.dataDir)).mode & 0o777, 0o700);
  assert.equal(JSON.parse(await readFile(join(connection.dataDir, 'connection.json'))).client_id, clientId);
  const returning = new URL(connection.begin());
  assert.equal(returning.searchParams.get('client_id'), clientId);
  assert.equal(returning.searchParams.has('agent_name_hint'), false);
  assert.equal(requested.length, 2);
});

test('Thiếu quyền hoặc hết hạn phải chặn inference mà không có fallback', async t => {
  let calls = 0;
  const { connection } = await fixture(t, async () => { calls++; throw Error('Không được gọi'); });
  connection.profile = { access_token: 'secret', scopes: [], expires_at: Date.now() + 600000 };
  await assert.rejects(connection.models(), /Chưa được cấp quyền/);
  await assert.rejects(connection.translate({ text: '中文', instructions: 'Dịch', model: 'test' }, () => {}), /Chưa được cấp quyền/);
  connection.profile.scopes = ['chatgpt.tokens.use.direct']; connection.profile.expires_at = 0;
  await assert.rejects(connection.models(), /hết hạn/);
  assert.equal(calls, 0);
});

test('SSE giữ nguyên Unicode khi chia byte, chấp nhận CRLF và frame cuối', async () => {
  const bytes = new TextEncoder().encode('data: {"type":"response.output_text.delta","delta":"Lâm An 林安"}\r\n\r\ndata: {"type":"response.completed"}');
  const chunks = [...bytes].map(b => Uint8Array.of(b));
  const stream = new ReadableStream({ start(c) { chunks.forEach(v => c.enqueue(v)); c.close(); } });
  const received = []; await readSSE(stream, event => received.push(event));
  assert.equal(received[0].delta, 'Lâm An 林安'); assert.equal(received[1].type, 'response.completed');
});

test('Dịch chỉ gọi Responses công khai; chưa completed không được báo thành công', async t => {
  let mode = 'complete', calls = 0;
  const { connection } = await fixture(t, async (url, options) => {
    calls++; assert.equal(url, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(options.body);
    assert.equal(body.store, false); assert.equal(body.stream, true); assert.equal(body.instructions, 'Dịch');
    assert.equal(body.input[0].content, '中文');
    const text = 'data: {"type":"response.output_text.delta","delta":"Văn bản"}\n\n' + (mode === 'complete' ? 'data: {"type":"response.completed","response":{"usage":{"input_tokens":3,"output_tokens":4}}}\n\n' : '');
    return new Response(text, { headers: { 'Content-Type': 'text/event-stream' } });
  });
  connection.profile = { access_token: 'secret', scopes: ['chatgpt.tokens.use.direct'], expires_at: Date.now() + 600000 };
  const events = [];
  await connection.translate({ text: '中文', instructions: 'Dịch', model: 'test-model' }, e => events.push(e));
  assert.deepEqual(events.map(e => e.type), ['delta', 'done']);
  mode = 'incomplete';
  await assert.rejects(connection.translate({ text: '中文', instructions: 'Dịch', model: 'test-model' }, () => {}), /chưa đầy đủ/);
  assert.equal(connection.busy, false); assert.equal(calls, 2);
});

test('HTTP loopback chặn host lạ, CSRF và gửi inference không có grant', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'inkport-http-'));
  const { server, origin } = await createPrototype({ port: 0, dataDir: dir, request: async () => { throw Error('Không được gọi OpenAI'); } });
  t.after(async () => { await new Promise(r => server.close(r)); await rm(dir, { recursive: true, force: true }); });
  const home = await fetch(origin); assert.equal(home.status, 200);
  const cookie = home.headers.get('set-cookie').split(';')[0];
  assert.ok(home.headers.get('content-security-policy').includes("frame-ancestors 'none'"));
  assert.equal((await fetch(origin + '/api/status')).status, 403);
  const wrongHost = await new Promise((resolve, reject) => {
    const req = http.get(origin + '/api/status', { headers: { cookie, host: 'attacker.invalid' } }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
  });
  assert.equal(wrongHost, 403);
  assert.equal((await fetch(origin + '/api/connect', { method: 'POST', headers: { cookie, origin: 'https://attacker.invalid', 'Content-Type': 'application/json' }, body: '{}' })).status, 403);
  const connect = await fetch(origin + '/api/connect', { method: 'POST', headers: { cookie, origin, 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(connect.status, 200);
  assert.equal(new URL((await connect.json()).url).origin, 'https://auth.openai.com');
  const translate = await fetch(origin + '/api/translate', { method: 'POST', headers: { cookie, origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '中文', instructions: 'Dịch', model: 'test' }) });
  assert.equal(translate.status, 403);
  assert.ok((await translate.json()).error.includes('Chưa được cấp quyền'));
});

test('Code exchange thất bại vẫn giữ client ID và khóa callback đang chạy', async t => {
  let entered, release;
  const tokenEntered = new Promise(resolve => { entered = resolve; });
  const tokenReleased = new Promise(resolve => { release = resolve; });
  const { connection, dir } = await fixture(t, async () => {
    entered(); await tokenReleased;
    return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
  });
  connection.begin();
  const promise = connection.callback(new URLSearchParams({ client_id: clientId, code: 'expired-code', state: connection.pending.state }));
  await tokenEntered;
  assert.throws(() => connection.begin(), /hoàn tất đăng nhập/);
  release(); await assert.rejects(promise, /kết nối lại/);
  const restored = new ChatGPTConnection({ dataDir: dir, redirectUri: connection.redirectUri });
  await restored.init();
  assert.equal(new URL(restored.begin()).searchParams.get('client_id'), clientId);
});

test('SSE chặn khung quá lớn dù gửi nguyên khung hoặc nhiều chunk', async () => {
  const frame = new TextEncoder().encode('data: ' + JSON.stringify({ type: 'anything', payload: 'x'.repeat(2_000_001) }) + '\n\n');
  for (const chunks of [[frame], [frame.slice(0, 1_000_000), frame.slice(1_000_000)]]) {
    const stream = new ReadableStream({ start(c) { chunks.forEach(v => c.enqueue(v)); c.close(); } });
    await assert.rejects(readSSE(stream, () => {}), /vượt giới hạn/);
  }
});

test('SSE lỗi cấp ngoài giữ mã lỗi; refusal và output rỗng không báo dịch thành công', async t => {
  let mode = 'error';
  const { connection } = await fixture(t, async () => {
    const events = mode === 'error' ? [{ type: 'response.output_text.delta', delta: 'Một phần' }, { type: 'error', code: 'subscription_sharing_usage_limit_exceeded' }] :
      mode === 'refusal' ? [{ type: 'response.refusal.delta', delta: 'Không thể xử lý yêu cầu này.' }, { type: 'response.completed' }] : [{ type: 'response.completed' }];
    return new Response(events.map(e => `data: ${JSON.stringify(e)}\n\n`).join(''));
  });
  connection.profile = { access_token: 'secret', scopes: ['chatgpt.tokens.use.direct'], expires_at: Date.now() + 600000 };
  const input = { text: '中文', instructions: 'Dịch', model: 'test' };
  await assert.rejects(connection.translate(input, () => {}), e => e.code === 'subscription_sharing_usage_limit_exceeded');
  mode = 'refusal'; await assert.rejects(connection.translate(input, () => {}), /Model từ chối dịch/);
  mode = 'empty'; await assert.rejects(connection.translate(input, () => {}), /không trả nội dung/);
});

test('Kết thúc ngay khi completed dù upstream chưa đóng kết nối', async t => {
  let cancelled = false;
  const stream = new ReadableStream({ start(c) {
    c.enqueue(new TextEncoder().encode('data: {"type":"response.completed","response":{"output":[{"content":[{"type":"output_text","text":"Bản dịch"}]}]}}\n\n'));
  }, cancel() { cancelled = true; } });
  const { connection } = await fixture(t, async () => new Response(stream));
  connection.profile = { access_token: 'secret', scopes: ['chatgpt.tokens.use.direct'], expires_at: Date.now() + 600000 };
  const events = [];
  await connection.translate({ text: '中文', instructions: 'Dịch', model: 'test' }, e => events.push(e));
  assert.equal(cancelled, true); assert.deepEqual(events.map(e => e.type), ['delta', 'done']);
  connection.profile.expires_at = Date.now() + 15000;
  assert.equal(connection.status().expired, true);
  assert.throws(() => connection.authorize(), /hết hạn/);
});
