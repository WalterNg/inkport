import test from 'node:test';
import assert from 'node:assert/strict';
import { workerHarness, tick } from './worker-harness.mjs';

const optionsMessage = (h, value) =>
  new Promise(resolve => h.handlers.message(value, { id: h.id, url: h.chrome.runtime.getURL('options.html') }, resolve));

function sseResponse(chunks) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

test('BYOK config does not leak apiKey and validates baseUrl', async () => {
  const h = workerHarness();
  delete h.storage.pairingKey;

  const initial = await optionsMessage(h, { type: 'providerGet' });
  assert.equal(initial.ok, true);
  assert.equal(initial.config.active, 'local-bridge');
  assert.equal(initial.config.byok.apiKeySet, false);

  const badUrl = await optionsMessage(h, {
    type: 'providerSave',
    config: { active: 'byok', byok: { preset: 'custom', baseUrl: 'http://evil.example/v1', apiKey: 'sk-secret', model: 'm1' } },
  });
  assert.ok(badUrl.error);

  const saved = await optionsMessage(h, {
    type: 'providerSave',
    config: { active: 'byok', byok: { preset: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-secret-123', model: 'deepseek-chat' } },
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.config.active, 'byok');
  assert.equal(saved.config.byok.apiKeySet, true);
  assert.equal(JSON.stringify(saved).includes('sk-secret-123'), false);

  const fetched = await optionsMessage(h, { type: 'providerGet' });
  assert.equal(fetched.config.active, 'byok');
  assert.equal(fetched.status.enabled, true);
  assert.equal(JSON.stringify(fetched).includes('sk-secret-123'), false);

  const cleared = await optionsMessage(h, { type: 'providerClearKey', fallbackLocal: true });
  assert.equal(cleared.ok, true);
  assert.equal(cleared.config.active, 'local-bridge');
  assert.equal(cleared.config.byok.apiKeySet, false);
});

test('BYOK translates text standalone without local pairingKey', async () => {
  const h = workerHarness(async (url, init) => {
    assert.equal(url, 'https://api.deepseek.com/v1/chat/completions');
    assert.equal(init.headers.Authorization, 'Bearer sk-live-test');
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'deepseek-chat');
    assert.equal(body.stream, true);
    return sseResponse([
      'data: {"choices":[{"delta":{"content":"Xin "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"chào!"}}]}\n\n',
      'data: [DONE]\n\n',
    ]);
  });
  delete h.storage.pairingKey;

  const saved = await optionsMessage(h, {
    type: 'providerSave',
    config: { active: 'byok', byok: { preset: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-live-test', model: 'deepseek-chat' } },
  });
  assert.equal(saved.ok, true);

  const s = h.session();
  await s.ui.send({ type: 'status', requestId: 'st1' });
  await tick();
  const statusEvent = s.ui.events.find(e => e.requestId === 'st1');
  assert.equal(statusEvent.enabled, true);
  assert.equal(statusEvent.provider, 'byok');

  await s.ui.send({ type: 'models', requestId: 'md1' });
  await tick();
  const modelsEvent = s.ui.events.find(e => e.requestId === 'md1');
  assert.ok(modelsEvent.models.some(m => m.slug === 'deepseek-chat'));

  await s.ui.send({
    type: 'translate',
    requestId: 'tr1',
    input: { text: 'test', instructions: 'Dịch sang tiếng Việt', model: 'deepseek-chat' },
  });
  await tick();

  const deltas = s.ui.events.filter(e => e.requestId === 'tr1' && e.type === 'delta').map(e => e.text).join('');
  const done = s.ui.events.find(e => e.requestId === 'tr1' && e.type === 'done');
  assert.equal(deltas, 'Xin chào!');
  assert.ok(done);
  s.ui.close();
});

test('BYOK comic translation streams bubbles using candidate bbox mapping', async () => {
  const h = workerHarness(async (url, init) => {
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'gemini-2.5-flash');
    assert.ok(Array.isArray(body.messages[1].content));
    return sseResponse([
      'data: {"choices":[{"delta":{"content":"{\\"id\\":1,\\"kind\\":\\"dialogue\\",\\"original\\":\\"你好\\",\\"translation\\":\\"Chào cậu!\\"}\\n"}}]}\n\n',
      'data: [DONE]\n\n',
    ]);
  });
  delete h.storage.pairingKey;

  await optionsMessage(h, {
    type: 'providerSave',
    config: {
      active: 'byok',
      byok: {
        preset: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        apiKey: 'gm-test-key',
        model: 'gemini-2.5-flash',
      },
    },
  });

  const s = h.session();
  let planned = false;
  const pageEvents = [];
  const origPost = s.page.send;
  // Hook comic page responses on the mock page port.
  const pagePort = h.port('inkport-page', { id: h.id, tab: { id: 42 }, frameId: 0, url: 'https://comic.example/ch1' }, event => {
    pageEvents.push(event);
    if (event.type === 'comicDetect') {
      queueMicrotask(() => pagePort.send({ type: 'comicState', requestId: event.requestId, valid: true, count: 1 }));
    } else if (event.type === 'comicPlanNext') {
      const nextPageIndex = planned ? -1 : 0;
      planned = true;
      queueMicrotask(() => pagePort.send({ type: 'comicNext', requestId: event.requestId, nextPageIndex, total: 1, pendingCount: 0, waitingForScroll: false }));
    } else if (event.type === 'comicCapturePage') {
      queueMicrotask(() => pagePort.send({
        type: 'comicCaptured',
        requestId: event.requestId,
        ok: true,
        slices: [{
          sliceIndex: 0,
          yOffsetRatio: 0,
          heightRatio: 1,
          dataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
          candidates: [{ id: 1, bbox: [100, 100, 220, 320] }],
        }],
      }));
    }
  });
  const uiPort = h.port('inkport-ui', { id: h.id, tab: { id: 42 }, frameId: 1, url: h.chrome.runtime.getURL('panel.html') });
  await uiPort.send({
    type: 'translate',
    requestId: 'cm1',
    input: { mode: 'comic', instructions: 'Dịch ngắn gọn', model: 'gemini-2.5-flash' },
  });
  await tick();

  const renderBubble = pageEvents.find(e => e.type === 'comicRenderBubble');
  assert.ok(renderBubble);
  assert.equal(renderBubble.bubble.translation, 'Chào cậu!');
  assert.deepEqual([...renderBubble.bubble.bbox], [100, 100, 220, 320]);
  assert.ok(uiPort.events.some(e => e.requestId === 'cm1' && e.type === 'done'));
  void origPost;
  s.ui.close();
  uiPort.close();
});
