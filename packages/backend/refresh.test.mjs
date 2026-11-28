import test from 'node:test';
import { generateKeyPairSync, sign } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ChatGPTConnection } from './auth.mjs';
import { createPrototype } from './server.mjs';

const direct = 'chatgpt.tokens.use.direct';
const profile = () => ({ client_id: 'issued-client', identity: { subject: 'verified-sub', email: 'test@example.invalid' }, access_token: 'old-access', refresh_token: 'old-refresh', scopes: [direct], expires_at: 0 });
const tokens = extra => ({ access_token: 'new-access', refresh_token: 'new-refresh', token_type: 'Bearer', expires_in: 3600, ...extra });
async function fixture(t, request) {
  const dir = await mkdtemp(join(tmpdir(), 'inkport-refresh-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const connection = new ChatGPTConnection({ dataDir: dir, redirectUri: 'http://127.0.0.1:1455/auth/callback', request });
  await connection.init(); connection.profile = profile(); return { connection, dir };
}
test('Gia hạn đúng OAuth, xoay token nguyên tử 0600, khởi động lại giữ token mới và không lộ qua status', async t => {
  let calls = 0;
  const { connection, dir } = await fixture(t, async (url, options) => {
    calls++; assert.equal(url, 'https://auth.openai.com/api/accounts/oauth/token');
    assert.equal(options.body.get('grant_type'), 'refresh_token');
    assert.equal(options.body.get('client_id'), 'issued-client');
    assert.equal(options.body.get('refresh_token'), 'old-refresh');
    assert.equal(options.body.get('resource'), 'https://api.openai.com/v1');
    assert.equal(options.body.has('scope'), false);
    assert.equal(options.redirect, 'error');
    return Response.json(tokens());
  });
  const state = await connection.sessionStatus();
  assert.equal(state.expired, false); assert.equal(state.enabled, true);
  assert.equal((await connection.ensureSession()).Authorization, 'Bearer new-access');
  assert.equal(calls, 1); assert.equal(JSON.stringify(state).includes('access'), false);
  // Mode POSIX không biểu diễn ACL Windows; companion kiểm kho mã hóa riêng.
  if (process.platform !== 'win32') assert.equal((await stat(join(dir, 'connection.json'))).mode & 0o777, 0o600);
  const saved = JSON.parse(await readFile(join(dir, 'connection.json'), 'utf8'));
  assert.equal(saved.refresh_token, 'new-refresh'); assert.deepEqual(saved.scopes, [direct]);
  const restored = new ChatGPTConnection({ dataDir: dir, redirectUri: connection.redirectUri, request: async () => { throw Error('Không gọi'); } });
  await restored.init(); assert.equal((await restored.ensureSession()).Authorization, 'Bearer new-access');
});
test('Nhiều status/model/dịch chỉ gia hạn một lần, khóa dịch và chặn đăng nhập cạnh tranh', async t => {
  let enter, release, refreshCalls = 0, inference = 0;
  const entered = new Promise(r => { enter = r; }), gate = new Promise(r => { release = r; });
  const { connection } = await fixture(t, async (url, options) => {
    if (url.endsWith('/oauth/token')) { refreshCalls++; enter(); await gate; return Response.json(tokens()); }
    assert.equal(options.headers.Authorization, 'Bearer new-access');
    if (url.endsWith('/models')) return Response.json({ models: [] });
    inference++; return new Response('data: {"type":"response.completed","response":{"output":[{"content":[{"type":"output_text","text":"Dịch"}]}]}}\n\n');
  });
  const translating = connection.translate({ text: '中文', instructions: 'Dịch', model: 'test' }, () => {});
  await entered;
  const status = connection.sessionStatus(), models = connection.models();
  await assert.rejects(connection.translate({}, () => {}), /đang chạy/);
  assert.throws(() => connection.begin(), /Đang dịch/);
  release(); await Promise.all([translating, status, models]);
  assert.equal(refreshCalls, 1); assert.equal(inference, 1); assert.equal(connection.busy, false);
});
test('invalid_grant yêu cầu đăng nhập lại, lưu trạng thái để không thử token vô hiệu sau restart', async t => {
  let calls = 0;
  const { connection, dir } = await fixture(t, async () => { calls++; return Response.json({ error: 'invalid_grant', error_description: 'SECRET' }, { status: 400 }); });
  const status = await connection.sessionStatus();
  assert.equal(status.expired, true); assert.match(status.error, /kết nối lại/); assert.equal(status.error.includes('SECRET'), false);
  await assert.rejects(connection.ensureSession(), /không thể gia hạn/); assert.equal(calls, 1);
  const restored = new ChatGPTConnection({ dataDir: dir, redirectUri: connection.redirectUri, request: async () => { calls++; } });
  await restored.init(); await assert.rejects(restored.ensureSession(), /kết nối lại/); assert.equal(calls, 1);
});
test('Lỗi mạng giữ token, gộp lỗi đồng thời, cooldown rồi cho thử lại mà không gọi inference', async t => {
  let calls = 0, fail = true;
  const { connection } = await fixture(t, async () => { calls++; if (fail) throw Error('SECRET'); return Response.json(tokens({ refresh_token: undefined })); });
  const results = await Promise.allSettled([connection.ensureSession(), connection.ensureSession(), connection.models()]);
  assert.ok(results.every(r => r.status === 'rejected' && !r.reason.message.includes('SECRET')));
  assert.equal(calls, 1); assert.equal(connection.profile.refresh_token, 'old-refresh');
  await assert.rejects(connection.ensureSession(), /30 giây/); assert.equal(calls, 1);
  connection.refreshFailure.retryAt = 0; fail = false; await connection.ensureSession();
  assert.equal(calls, 2); assert.equal(connection.profile.refresh_token, 'old-refresh'); assert.equal(connection.lastError, null);
});
test('Quyền bị giảm sau refresh được lưu và chặn inference; phiên còn dài không refresh', async t => {
  let calls = 0;
  const { connection } = await fixture(t, async () => { calls++; return Response.json(tokens({ scope: 'openid' })); });
  connection.profile.expires_at = Date.now() + 3600000;
  await connection.ensureSession(); assert.equal(calls, 0);
  connection.profile.expires_at = Date.now() + 10000;
  await assert.rejects(connection.ensureSession(), /Chưa được cấp quyền/);
  assert.deepEqual(connection.profile.scopes, ['openid']); assert.equal(calls, 1);
  await assert.rejects(connection.models(), /Chưa được cấp quyền/); assert.equal(calls, 1);
});
test('Phản hồi hỏng, ID token không hợp lệ và ghi file lỗi không được kích hoạt token mới', async t => {
  for (const response of [tokens({ expires_in: 0 }), tokens({ refresh_token: '' }), tokens({ scope: [] }), tokens({ id_token: 'bad-token' }), tokens()]) {
    const { connection } = await fixture(t, async url => Response.json(url.endsWith('/jwks.json') ? { keys: [] } : response));
    if (response.id_token === undefined && response.expires_in === 3600 && response.refresh_token === 'new-refresh' && response.scope === undefined)
      connection.save = async () => { throw Error('SECRET IO'); };
    await assert.rejects(connection.ensureSession(), /gia hạn/);
    assert.equal(connection.profile.access_token, 'old-access');
    assert.equal(connection.lastError.includes('SECRET'), false);
  }
});
test('Hủy khi đang refresh không gửi dịch; refresh chung vẫn lưu cho tab khác', async t => {
  let release, entered, inference = 0;
  const gate = new Promise(r => { release = r; }), entry = new Promise(r => { entered = r; });
  const { connection } = await fixture(t, async url => {
    if (url.endsWith('/oauth/token')) { entered(); await gate; return Response.json(tokens()); }
    inference++; throw Error('Không gọi');
  });
  const abort = new AbortController();
  const translating = connection.translate({}, () => {}, abort.signal);
  await entry; abort.abort(); release(); await assert.rejects(translating, { name: 'AbortError' });
  assert.equal(inference, 0); assert.equal(connection.busy, false); assert.equal(connection.profile.access_token, 'new-access');
});
test('HTTP status và dịch tự gia hạn, không cần extension mới hay đăng nhập lại', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'inkport-refresh-http-')); let refreshCalls = 0, inference = 0;
  const app = await createPrototype({ port: 0, dataDir: dir, request: async url => {
    if (url.endsWith('/oauth/token')) { refreshCalls++; return Response.json(tokens()); }
    inference++; return new Response('data: {"type":"response.completed","response":{"output":[{"content":[{"type":"output_text","text":"Bản dịch"}]}]}}\n\n');
  } });
  t.after(async () => { app.server.closeAllConnections(); await new Promise(r => app.server.close(r)); await rm(dir, { recursive: true, force: true }); });
  app.connection.profile = profile();
  const home = await fetch(app.origin), cookie = home.headers.get('set-cookie').split(';')[0];
  const status = await fetch(app.origin + '/api/status', { headers: { cookie } });
  assert.equal((await status.json()).expired, false); assert.equal(refreshCalls, 1);
  app.connection.profile.expires_at = 0;
  const result = await fetch(app.origin + '/api/translate', { method: 'POST', headers: { cookie, origin: app.origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '中文', instructions: 'Dịch', model: 'test' }) });
  assert.equal(result.status, 200); assert.match(await result.text(), /"type":"done"/); assert.equal(refreshCalls, 2); assert.equal(inference, 1);
});

test('Ghi file lỗi tạm thời thử lưu lại token đã xoay, không gửi lại refresh token cũ', async t => {
  let tokenCalls = 0;
  const { connection } = await fixture(t, async () => { tokenCalls++; return Response.json(tokens()); });
  const save = connection.save.bind(connection); let fail = true;
  connection.save = async (...args) => { if (fail) throw Error('IO failure'); return save(...args); };
  await assert.rejects(connection.ensureSession(), /gia hạn/);
  assert.equal(tokenCalls, 1); fail = false; connection.refreshFailure.retryAt = 0;
  await connection.ensureSession(); assert.equal(tokenCalls, 1); assert.equal(connection.profile.refresh_token, 'new-refresh');
});
test('Thời hạn gia hạn tính từ trước request, không cộng thêm thời gian mạng', async t => {
  const now = Date.now; let clock = now(); t.after(() => { Date.now = now; });
  const { connection } = await fixture(t, async () => { clock += 120000; return Response.json(tokens()); });
  Date.now = () => clock; const before = clock;
  await connection.ensureSession(); assert.equal(connection.profile.expires_at, before + 3600000);
});
test('Ngắt HTTP trong lúc refresh không gửi inference, lần status sau dùng phiên đã gia hạn', async t => {
  let enter, release, inference = 0;
  const entered = new Promise(r => { enter = r; }), gate = new Promise(r => { release = r; });
  const dir = await mkdtemp(join(tmpdir(), 'inkport-refresh-cancel-'));
  const app = await createPrototype({ port: 0, dataDir: dir, request: async url => {
    if (url.endsWith('/oauth/token')) { enter(); await gate; return Response.json(tokens()); }
    inference++; throw Error('Không gọi');
  } });
  t.after(async () => { app.server.closeAllConnections(); await new Promise(r => app.server.close(r)); await rm(dir, { recursive: true, force: true }); });
  app.connection.profile = profile();
  const home = await fetch(app.origin), cookie = home.headers.get('set-cookie').split(';')[0];
  const abort = new AbortController();
  const translating = fetch(app.origin + '/api/translate', { method: 'POST', signal: abort.signal, headers: { cookie, origin: app.origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '中文', instructions: 'Dịch', model: 'test' }) });
  const rejected = assert.rejects(translating, { name: 'AbortError' });
  await entered;
  // Socket đang mở từ fetch; closeAllConnections đóng server-side trước khi refresh xong.
  abort.abort(); app.server.closeAllConnections(); await rejected;
  await new Promise(r => setImmediate(r)); release();
  await app.connection.refreshing;
  await new Promise(r => setTimeout(r, 20));
  assert.equal(inference, 0); assert.equal((await app.connection.sessionStatus()).expired, false);
});
test('HTTP status lỗi tạm thời cho thử lại sau cooldown và khôi phục không OAuth đăng nhập', async t => {
  let fail = true, calls = 0;
  const dir = await mkdtemp(join(tmpdir(), 'inkport-refresh-retry-'));
  const app = await createPrototype({ port: 0, dataDir: dir, request: async () => { calls++; if (fail) throw Error('network'); return Response.json(tokens()); } });
  t.after(async () => { app.server.closeAllConnections(); await new Promise(r => app.server.close(r)); await rm(dir, { recursive: true, force: true }); });
  app.connection.profile = profile();
  const home = await fetch(app.origin), cookie = home.headers.get('set-cookie').split(';')[0];
  const status = async () => (await fetch(app.origin + '/api/status', { headers: { cookie } })).json();
  assert.equal((await status()).retryable, true); assert.equal((await status()).retryable, true); assert.equal(calls, 1);
  fail = false; app.connection.refreshFailure.retryAt = 0;
  const restored = await status(); assert.equal(restored.expired, false); assert.equal(restored.retryable, undefined); assert.equal(calls, 2);
});


test('JWKS lỗi sau rotation: thử lại xác minh cùng token mới, giữ đúng tài khoản và không yêu cầu nonce cũ', async t => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = { ...publicKey.export({ format: 'jwk' }), kid: 'refresh-key', use: 'sig', alg: 'RS256' };
  const encoded = data => Buffer.from(JSON.stringify(data)).toString('base64url');
  const header = encoded({ alg: 'RS256', kid: key.kid });
  const claims = encoded({ iss: 'https://auth.openai.com', aud: 'issued-client', sub: 'verified-sub', exp: Date.now()/1000 + 3600 });
  const id = `${header}.${claims}.${sign('RSA-SHA256', Buffer.from(`${header}.${claims}`), privateKey).toString('base64url')}`;
  let failed = true, refreshCalls = 0;
  const { connection } = await fixture(t, async url => {
    if (url.endsWith('/oauth/token')) { refreshCalls++; return Response.json(tokens({ id_token: id })); }
    if (failed) throw Error('network jwks');
    return Response.json({ keys: [key] });
  });
  await assert.rejects(connection.ensureSession(), /gia hạn/);
  failed = false; connection.refreshFailure.retryAt = 0;
  await connection.ensureSession(); assert.equal(refreshCalls, 1);
  assert.equal(connection.profile.id_token, id); assert.equal(connection.profile.identity.subject, 'verified-sub');
});
