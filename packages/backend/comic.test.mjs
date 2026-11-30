import test from 'node:test';
import assert from 'node:assert/strict';
import { validateComicTranslation, parseComicBubbles, buildComicUserContent, serveComicTranslation, fetchComicImage, isPrivateOrReservedIp } from './comic.mjs';
import { validateTranslation } from './extension-bridge.mjs';

const SAMPLE_IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/';

test('validateComicTranslation accepts valid comic payload and rejects invalid image or fields', () => {
  assert.doesNotThrow(() => validateTranslation({
    mode: 'comic',
    instructions: 'Dịch ngắn gọn tự nhiên.',
    model: 'gpt-5',
    image: SAMPLE_IMG,
    context: 'Nhân vật A: Đi thôi!',
    pageIndex: 0,
    sliceIndex: 0
  }));

  assert.throws(() => validateComicTranslation({
    mode: 'comic',
    instructions: 'Dịch',
    model: 'gpt-5',
    image: 'https://example.com/page.jpg'
  }), /Ảnh truyện tranh/);

  assert.throws(() => validateComicTranslation({
    mode: 'comic',
    instructions: '',
    model: 'gpt-5',
    image: SAMPLE_IMG
  }), /instructions/);
});

test('parseComicBubbles extracts JSON, strips SFX, clamps coords, and preserves styles', () => {
  const raw = '```json\n' + JSON.stringify({
    bubbles: [
      {
        bbox: [-10, 50, 220, 480],
        kind: 'shout',
        shape: 'jagged',
        orientation: 'vertical',
        original: 'うわあああ！',
        translation: 'ÁAAAA……!',
        style: { textColor: '#fff', bgColor: '#111111', bold: true, stroke: true, align: 'center' }
      },
      {
        bbox: [300, 100, 450, 350],
        kind: 'sfx',
        original: 'ドゴォン',
        translation: 'ĐÙNG'
      },
      {
        bbox: [500, 600, 620, 900],
        kind: 'narration',
        original: 'Meanwhile...',
        translation: 'Trong lúc đó…'
      }
    ]
  }) + '\n```';

  const bubbles = parseComicBubbles(raw);
  assert.equal(bubbles.length, 2);
  assert.deepEqual(bubbles[0].bbox, [0, 50, 220, 480]);
  assert.equal(bubbles[0].kind, 'shout');
  assert.equal(bubbles[0].shape, 'jagged');
  assert.equal(bubbles[0].style.textColor, '#ffffff');
  assert.equal(bubbles[0].style.bgColor, '#111111');
  assert.equal(bubbles[0].style.bold, true);
  assert.equal(bubbles[0].style.stroke, true);
  assert.equal(bubbles[0].translation, 'ÁAAAA...!');

  assert.equal(bubbles[1].kind, 'narration');
  assert.equal(bubbles[1].shape, 'rect');
  assert.equal(bubbles[1].style.align, 'left');
  assert.equal(bubbles[1].translation, 'Trong lúc đó...');
});

test('serveComicTranslation sends multimodal input_image content and emits comicBubbles + done', async () => {
  let capturedRequest = null;
  const fakeConnection = {
    async translate(req, onEvent) {
      capturedRequest = req;
      onEvent({ type: 'delta', text: '{"bubbles":[{"bbox":[100,100,260,340],"kind":"dialogue","original":"你好","translation":"Xin chào!"}]}' });
      onEvent({ type: 'done', usage: { total_tokens: 123 } });
    }
  };

  const events = [];
  await serveComicTranslation(fakeConnection, {
    mode: 'comic',
    instructions: 'Dịch tự nhiên.',
    model: 'gpt-5',
    image: SAMPLE_IMG,
    context: 'Trước đó: Cậu ổn chứ?',
    pageIndex: 2,
    sliceIndex: 1
  }, e => events.push(e));

  assert.equal(capturedRequest.model, 'gpt-5');
  assert.ok(Array.isArray(capturedRequest.content));
  assert.equal(capturedRequest.content[0].type, 'input_text');
  assert.match(capturedRequest.content[0].text, /Cậu ổn chứ/);
  assert.equal(capturedRequest.content[1].type, 'input_image');
  assert.equal(capturedRequest.content[1].image_url, SAMPLE_IMG);

  const summary = events.find(e => e.type === 'comicBubbles');
  const streamed = events.filter(e => e.type === 'comicBubble');
  const doneEvent = events.at(-1);
  assert.equal(streamed.length, 1);
  assert.equal(streamed[0].bubble.translation, 'Xin chào!');
  assert.equal(summary.pageIndex, 2);
  assert.equal(summary.sliceIndex, 1);
  assert.equal(summary.bubbles.length, 1);
  assert.equal(summary.bubbles[0].translation, 'Xin chào!');
  assert.equal(doneEvent.type, 'done');
  assert.deepEqual(doneEvent.usage, { total_tokens: 123 });
});

test('buildComicUserContent works without previous context', () => {
  const parts = buildComicUserContent({ image: SAMPLE_IMG });
  assert.equal(parts.length, 2);
  assert.equal(parts[0].type, 'input_text');
  assert.equal(parts[1].type, 'input_image');
});

test('Set-of-Mark mode maps item IDs to exact candidate bboxes and accepts optional extra bubbles', async () => {
  const candidates = [
    { id: 1, bbox: [50, 60, 220, 340], shape: 'oval', bgColor: '#ffffff' },
    { id: 2, bbox: [300, 500, 480, 780], shape: 'rect', bgColor: '#f8f8f8' }
  ];
  assert.doesNotThrow(() => validateTranslation({
    mode: 'comic',
    instructions: 'Dịch ngắn gọn.',
    model: 'gpt-5',
    image: SAMPLE_IMG,
    candidates
  }));

  let capturedReq = null;
  const fakeConnection = {
    async translate(req, onEvent) {
      capturedReq = req;
      onEvent({
        type: 'delta',
        text: JSON.stringify({
          items: [
            { id: 2, kind: 'narration', original: 'Meanwhile', translation: 'Trong lúc đó...' },
            { id: 1, kind: 'shout', original: 'Stop!', translation: 'Dừng lại!' }
          ],
          extra: [
            { bbox: [700, 100, 820, 380], kind: 'dialogue', original: 'Hey!', translation: 'Này!' }
          ]
        })
      });
      onEvent({ type: 'done', usage: null });
    }
  };

  const events = [];
  await serveComicTranslation(fakeConnection, {
    mode: 'comic',
    instructions: 'Dịch ngắn gọn.',
    model: 'gpt-5',
    image: SAMPLE_IMG,
    candidates,
    pageIndex: 0,
    sliceIndex: 0
  }, e => events.push(e));

  assert.equal(capturedReq.concurrent, true);
  const summary = events.find(e => e.type === 'comicBubbles');
  assert.equal(summary.bubbles.length, 3);
  assert.deepEqual(summary.bubbles[0].bbox, [300, 500, 480, 780]);
  assert.equal(summary.bubbles[0].kind, 'narration');
  assert.deepEqual(summary.bubbles[1].bbox, [50, 60, 220, 340]);
  assert.equal(summary.bubbles[1].kind, 'shout');
  assert.deepEqual(summary.bubbles[2].bbox, [700, 100, 820, 380]);
});

test('serveComicTranslation streams NDJSON comicBubble events incrementally as each line completes', async () => {
  const candidates = [
    { id: 1, bbox: [40, 50, 200, 320], shape: 'oval', bgColor: '#ffffff' },
    { id: 2, bbox: [280, 400, 460, 720], shape: 'oval', bgColor: '#ffffff' }
  ];
  const emittedDuringStream = [];
  const fakeConnection = {
    async translate(_req, onEvent) {
      onEvent({ type: 'delta', text: '{"id":1,"kind":"dialogue","original":"Hi","translation":"Chào!"}\n' });
      // Bubble #1 must already be emitted before bubble #2 even arrives!
      emittedDuringStream.push('after-line-1');
      onEvent({ type: 'delta', text: '{"id":2,"kind":"shout","original":"Run!","translation":"Chạy đi!"}\n' });
      onEvent({ type: 'delta', text: '{"bbox":[600,100,750,350],"kind":"narration","original":"Later","translation":"Sau đó"}\n' });
      onEvent({ type: 'done', usage: null });
    }
  };

  const events = [];
  await serveComicTranslation(fakeConnection, {
    mode: 'comic',
    instructions: 'Dịch ngắn gọn.',
    model: 'gpt-5',
    image: SAMPLE_IMG,
    candidates,
    pageIndex: 0,
    sliceIndex: 0
  }, e => {
    events.push(e);
    if (e.type === 'comicBubble') emittedDuringStream.push(e.bubble.translation);
  });

  // Verify incremental emission order: Chào! arrived BEFORE after-line-1
  assert.equal(emittedDuringStream[0], 'Chào!');
  assert.equal(emittedDuringStream[1], 'after-line-1');
  assert.equal(emittedDuringStream[2], 'Chạy đi!');
  assert.equal(emittedDuringStream[3], 'Sau đó');
  const summary = events.find(e => e.type === 'comicBubbles');
  assert.equal(summary.bubbles.length, 3);
});

test('serveComicTranslation sends reasoning low by default and falls back cleanly when unsupported', async () => {
  const seenReasonings = [];
  const fakeConnection = {
    async translate(req, onEvent) {
      seenReasonings.push(req.reasoning ?? null);
      if (req.reasoning) {
        const err = new Error('Model does not support reasoning');
        err.status = 400;
        throw err;
      }
      onEvent({ type: 'delta', text: '{"bbox":[100,100,250,350],"kind":"dialogue","original":"Yo","translation":"Này"}\n' });
      onEvent({ type: 'done', usage: null });
    }
  };

  const events1 = [];
  await serveComicTranslation(fakeConnection, {
    mode: 'comic',
    instructions: 'Dịch ngắn gọn.',
    model: 'legacy-vision-model',
    image: SAMPLE_IMG
  }, e => events1.push(e));

  assert.deepEqual(seenReasonings, [{ effort: 'low' }, null]);
  assert.equal(events1.find(e => e.type === 'comicBubbles').bubbles.length, 1);

  // Second call for the same unsupported model skips reasoning immediately without retry
  const events2 = [];
  await serveComicTranslation(fakeConnection, {
    mode: 'comic',
    instructions: 'Dịch ngắn gọn.',
    model: 'legacy-vision-model',
    image: SAMPLE_IMG
  }, e => events2.push(e));
  assert.deepEqual(seenReasonings, [{ effort: 'low' }, null, null]);
});

test('fetchComicImage blocks private/loopback hosts and fetches public images with origin Referer', async () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.1'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);

  await assert.rejects(() => fetchComicImage({ url: 'http://127.0.0.1:1455/secret.png' }), /nội bộ|cục bộ/);
  await assert.rejects(() => fetchComicImage({ url: 'http://localhost/test.png' }), /cục bộ/);
  await assert.rejects(() => fetchComicImage(
    { url: 'https://evil.example/page.jpg' },
    { lookup: async () => [{ address: '10.1.2.3', family: 4 }] }
  ), /nội bộ/);

  let seenHeaders = null;
  const fakeFetch = async (url, init) => {
    seenHeaders = init.headers;
    return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), {
      status: 200,
      headers: { 'content-type': 'image/jpeg' }
    });
  };
  const result = await fetchComicImage(
    { url: 'https://cdn.example/ch1/01.jpg', referer: 'https://reader.example/manga/demo/ch-1?token=secret' },
    { request: fakeFetch, lookup: async () => [{ address: '93.184.216.34', family: 4 }] }
  );
  assert.equal(seenHeaders.Referer, 'https://reader.example/');
  assert.equal(result.mime, 'image/jpeg');
  assert.ok(result.dataUrl.startsWith('data:image/jpeg;base64,'));
});
