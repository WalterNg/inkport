import test from 'node:test';
import assert from 'node:assert/strict';
import { workerHarness, tick } from './worker-harness.mjs';
const input = { text: 'test', instructions: 'translate', model: 'test' };
test('rejects foreign/page/subframe UI senders; content ports cannot request inference', async () => {
  const h = workerHarness();
  for (const sender of [{ id: 'foreign', frameId: 0, tab: { id: 9 }, url: 'https://x.test' }, { id: h.id, frameId: 2, tab: { id: 9 }, url: 'https://x.test' }, { id: h.id, frameId: 0, tab: { id: 9 }, url: 'file:///tmp/x' }]) assert.equal(h.port('inkport-page', sender).rejected, true);
  const s = h.session();
  assert.equal(h.port('inkport-ui', { id: h.id, frameId: 2, tab: { id: 9 }, url: 'https://novel.example/panel.html' }).rejected, true);
  assert.equal(h.port('inkport-ui', { id: h.id, frameId: 0, tab: { id: 9 }, url: h.chrome.runtime.getURL('panel.html') }).rejected, true);
  assert.equal(h.port('inkport-ui', { id: h.id, frameId: 2, tab: { id: 9 }, url: h.chrome.runtime.getURL('panel.html'), origin: 'null' }).rejected, true);
  await s.page.send({ type: 'translate', input }); assert.equal(h.calls.length, 0);
  s.ui.close();
});
test('only options can pair, including options in a tab; keys never cross content/UI ports', async () => {
  const h = workerHarness(async () => Response.json({ key: 'new-secret' })); let result;
  assert.equal(h.handlers.message({ type: 'pair', code: 'x' }, { id: h.id, tab: { id: 9 }, url: 'https://novel.example' }, r => result = r), undefined);
  assert.equal(h.calls.length, 0);
  assert.equal(h.handlers.message({ type: 'pair', code: 'code' }, { id: h.id, tab: { id: 10 }, url: h.chrome.runtime.getURL('options.html') }, r => result = r), true);
  await tick(); await tick(); assert.equal(result.ok, true); assert.equal(h.storage.pairingKey, 'new-secret');
  assert.equal(h.writes[0].accessLevel, 'TRUSTED_CONTEXTS');
  const s = h.session(); await s.ui.send({ type: 'key' }); await s.page.send({ type: 'key' });
  assert.ok(!JSON.stringify([...s.page.events, ...s.ui.events]).includes('new-secret')); s.ui.close();
});
test('fixed endpoint, ID and bearer; successful stream forwards delta/done with request identity', async () => {
  const h = workerHarness(async () => new Response('{"type":"delta","text":"bản dịch"}\n{"type":"done"}\n'));
  const s = h.session();
  await s.ui.send({ type: 'translate', requestId: '42', input, url: 'https://attacker.example' });
  assert.equal(h.calls[0][0], 'http://127.0.0.1:1455/extension/translate');
  assert.equal(h.calls[0][1].headers.Authorization, 'Bearer secret-key');
  assert.equal(h.calls[0][1].headers['X-Inkport-Extension-Id'], h.id);
  assert.deepEqual(s.ui.events.map(e => e.type), ['delta', 'done']);
  assert.equal(s.ui.events.at(-1).requestId, '42'); assert.ok(!JSON.stringify(s.ui.events).includes('secret-key')); s.ui.close();
});
test('stale region cannot be translated; second request does not detach cancellation owner', async () => {
  let signal;
  const h = workerHarness(async (_url, init) => { signal = init.signal; return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(Error('abort'), { name: 'AbortError' })))); });
  const s = h.session(); s.setRegion({ valid: false, text: 'test' });
  await s.ui.send({ type: 'translate', requestId: 'bad', input }); assert.equal(h.calls.length, 0);
  s.setRegion({ valid: true, text: 'test' });
  const running = s.ui.send({ type: 'translate', requestId: 'first', input }); await tick();
  await s.ui.send({ type: 'translate', requestId: 'second', input });
  await s.ui.send({ type: 'cancel' }); await running;
  assert.equal(signal.aborted, true); assert.equal(s.ui.events.at(-1).operation, 'translate');
  assert.equal(s.ui.events.at(-1).requestId, 'first'); s.ui.close();
});
test('disconnect aborts upstream; incomplete streams never emit done', async () => {
  let signal;
  const h = workerHarness(async (_url, init) => { signal = init.signal; return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(Error('abort'), { name: 'AbortError' })))); });
  const s = h.session(); const running = s.ui.send({ type: 'translate', requestId: '1', input }); await tick(); s.ui.close(); await running;
  assert.equal(signal.aborted, true);
  const next = workerHarness(async () => new Response('{"type":"delta","text":"partial"}\n'));
  const n = next.session(); await n.ui.send({ type: 'translate', requestId: '2', input });
  assert.equal(n.ui.events.at(-1).type, 'error'); assert.ok(!n.ui.events.some(e => e.type === 'done')); n.ui.close();
});
test('concurrent prompt saves are durable and storage errors are returned with operation', async () => {
  const h = workerHarness(), a = h.session(1), b = h.session(2);
  await Promise.all([a.ui.send({ type: 'promptSave', requestId: 'a', name: 'Bộ A', prompt: 'Prompt A' }), b.ui.send({ type: 'promptSave', requestId: 'b', name: 'Bộ B', prompt: 'Prompt B' })]);
  assert.deepEqual(h.storage.prompts, { 'Bộ A': 'Prompt A', 'Bộ B': 'Prompt B' });
  h.failStorage(); await a.ui.send({ type: 'promptSave', requestId: 'c', name: 'C', prompt: 'failed' });
  assert.equal(a.ui.events.at(-1).type, 'error'); assert.equal(a.ui.events.at(-1).operation, 'promptSave');
  assert.equal(h.storage.prompts.C, undefined); a.ui.close(); b.ui.close();
});
