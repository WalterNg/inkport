import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import {
  cleanSourceText,
  postProcessVietnamese,
  encodeOverlaySource,
  createPlanFilter,
  createTextPostProcessor,
  createOverlayStreamParser,
  createTranslationHarness
} from './harness/index.mjs';

async function loadExtensionParagraphs() {
  const code = await readFile(new URL('../../apps/extension/paragraphs.js', import.meta.url), 'utf8');
  const ctx = { globalThis: {} };
  vm.runInNewContext(code, ctx);
  return ctx.globalThis.InkportParagraphs;
}

test('cleanSourceText & postProcessVietnamese strip full-width indents and normalize Chinese ellipses', () => {
  assert.equal(cleanSourceText('\u3000\u3000学校……\r\n\u3000\u3000第二段'), '学校……\n第二段');
  assert.equal(postProcessVietnamese('\u3000\u3000Trường quân đội……\n\u3000\u3000Cậu cúi đầu…'), 'Trường quân đội...\nCậu cúi đầu...');
});

test('PlanFilter hides <<<PLAN>>> block even when split 1 char at a time and strips wrapper tags', () => {
  const raw = '  <<<PLAN>>>\n- Thể loại: ABO hiện đại\n- Lý Ngọc Đăng: nam, gọi mẹ\n<<<END_PLAN>>>\n<<<TRANSLATION>>>\nTrường quân đội……\n\nCậu cúi đầu.<<<END_TRANSLATION>>>';
  let out = '';
  const post = createTextPostProcessor(chunk => { out += chunk; });
  const filter = createPlanFilter(chunk => post.push(chunk));
  for (const ch of raw) filter.push(ch);
  filter.finish();
  post.finish();
  assert.equal(out, 'Trường quân đội...\n\nCậu cúi đầu.');
});

test('PlanFilter falls back gracefully when model skips <<<PLAN>>> or omits <<<END_PLAN>>>', () => {
  let direct = '';
  const f1 = createPlanFilter(c => { direct += c; });
  for (const ch of 'Đêm dần khuya, Lâm An đẩy cửa.') f1.push(ch);
  f1.finish();
  assert.equal(direct, 'Đêm dần khuya, Lâm An đẩy cửa.');

  let noClose = '';
  const f2 = createPlanFilter(c => { noClose += c; });
  f2.push('<<<PLAN>>>\n- ghi chú\n<<<TRANSLATION>>>\nNội dung dịch.');
  f2.finish();
  assert.equal(noClose, 'Nội dung dịch.');
});

test('Overlay harness encodes lightweight [pK] source and emits NDJSON 100% compatible with extension InkportParagraphs.parser', async () => {
  const InkportParagraphs = await loadExtensionParagraphs();
  const paragraphs = [
    { id: 'p1', runs: [{ text: '\u3000\u3000军校……', marks: [] }] },
    { id: 'p2', runs: [{ text: '他说：', marks: [] }, { text: '“抱歉”', marks: ['bold'] }, { text: '。', marks: [] }] },
    { id: 'p3', runs: [{ text: '第一行\n\n第二行', marks: ['italic'] }] }
  ];
  const encoded = encodeOverlaySource(paragraphs);
  assert.match(encoded, /^\[p1\] 军校……/);
  assert.match(encoded, /\[p2\] <s0>他说：<\/s0><s1>“抱歉”<\/s1><s2>。<\/s2>/);

  const harness = createTranslationHarness({
    mode: 'overlay',
    text: paragraphs.map(p => p.runs.map(r => r.text).join('')).join('\n'),
    instructions: 'Dịch mượt.',
    model: 'test-model',
    paragraphs
  });

  const emitted = [];
  const emit = event => emitted.push(event);
  const streamText = [
    '<<<PLAN>>>\n- ABO hiện đại\n<<<END_PLAN>>>\n<<<TRANSLATION>>>\n',
    '[p1] Trường quân đội……\n\n',
    '[p2] <s0>Anh nói: </s0><s1>"Xin lỗi, tôi không cần rót thêm trà đâu"</s1><s2>.</s2>\n\n',
    '[p3] Dòng một\nDòng hai'
  ].join('');

  // Feed in tiny chunks to stress streaming parser boundaries.
  for (let i = 0; i < streamText.length; i += 5) {
    harness.handleEvent({ type: 'delta', text: streamText.slice(i, i + 5) }, emit);
  }
  harness.handleEvent({ type: 'done', usage: { input_tokens: 10, output_tokens: 20 } }, emit);

  assert.equal(emitted.at(-1).type, 'done');
  const ndjson = emitted.filter(e => e.type === 'delta').map(e => e.text).join('');

  // Validate directly against the real extension parser!
  const parsed = [];
  const extParser = InkportParagraphs.parser(paragraphs, p => parsed.push(p));
  extParser.push(ndjson);
  assert.equal(extParser.finish(), 3);
  assert.equal(parsed[0].runs[0].text, '\u3000\u3000Trường quân đội...');
  assert.equal(parsed[1].runs[1].text, '"Xin lỗi, tôi không cần rót thêm trà đâu"');
  assert.deepEqual([...parsed[1].runs[1].marks], ['bold']);
  assert.equal(parsed[2].runs[0].text, 'Dòng một\n\nDòng hai');
});

test('Overlay parser recovers cleanly when LLM drops inline <sK> tags on a multi-run paragraph', async () => {
  const InkportParagraphs = await loadExtensionParagraphs();
  const paragraphs = [
    { id: 'p1', runs: [{ text: 'Before ', marks: [] }, { text: 'important', marks: ['bold'] }, { text: ' after', marks: [] }] }
  ];
  const lines = [];
  const parser = createOverlayStreamParser(paragraphs, line => lines.push(line));
  parser.push('[p1] Phần đầu rất quan trọng và phần sau.');
  parser.finish();

  const received = [];
  const extParser = InkportParagraphs.parser(paragraphs, p => received.push(p));
  extParser.push(lines.join(''));
  assert.equal(extParser.finish(), 1);
  assert.equal(received[0].runs.length, 3);
  assert.deepEqual([...received[0].runs[1].marks], ['bold']);
});

test('Overlay parser rejects missing or out-of-order paragraphs instead of misaligning', () => {
  const paragraphs = [
    { id: 'p1', runs: [{ text: 'One', marks: [] }] },
    { id: 'p2', runs: [{ text: 'Two', marks: [] }] }
  ];
  const pMissing = createOverlayStreamParser(paragraphs, () => {});
  pMissing.push('[p1] Một');
  assert.throws(() => pMissing.finish(), /chưa đủ số đoạn/);

  const pWrongOrder = createOverlayStreamParser(paragraphs, () => {});
  pWrongOrder.push('[p2] Hai\n[p1] Một');
  assert.throws(() => pWrongOrder.finish(), /không khớp thứ tự/);
});

test('Harness run skips repair when output has zero CJK leaks (zero extra calls)', async () => {
  const paragraphs = [{ id: 'p1', runs: [{ text: '带着一丝期盼，洛珈继续观看面板上的信息。', marks: [] }] }];
  const harness = createTranslationHarness({
    mode: 'overlay',
    text: paragraphs[0].runs[0].text,
    instructions: 'Dịch',
    model: 'test-model',
    paragraphs
  });
  let calls = 0;
  const connection = {
    async translate(_req, onEvent) {
      calls++;
      onEvent({ type: 'delta', text: '<<<PLAN>>>\n- 洛珈 → Lạc Già\n<<<END_PLAN>>>\n<<<TRANSLATION>>>\n[p1] Mang theo chút mong chờ, Lạc Già tiếp tục xem thông tin trên bảng điều khiển.' });
      onEvent({ type: 'done', usage: { input_tokens: 10, output_tokens: 20 } });
    }
  };
  const events = [];
  await harness.run(connection, e => events.push(e));
  assert.equal(calls, 1);
  assert.equal(events.some(e => e.type === 'paragraphUpdate'), false);
  assert.equal(events.at(-1).type, 'done');
});

test('Harness run detects leaked CJK in overlay mode and live-patches only dirty paragraphs', async () => {
  const paragraphs = [
    { id: 'p1', runs: [{ text: '\u3000\u3000夜色渐深。', marks: [] }] },
    { id: 'p2', runs: [{ text: '\u3000\u3000带着一丝期盼，洛珈继续观看面板上的信息。', marks: [] }] }
  ];
  const harness = createTranslationHarness({
    mode: 'overlay',
    text: paragraphs.map(p => p.runs[0].text).join('\n'),
    instructions: 'Dịch',
    model: 'test-model',
    paragraphs
  });
  let calls = 0;
  const connection = {
    async translate(req, onEvent) {
      calls++;
      if (calls === 1) {
        onEvent({ type: 'delta', text: '<<<PLAN>>>\n- 洛珈 → Lạc Già\n<<<END_PLAN>>>\n<<<TRANSLATION>>>\n[p1] Đêm dần khuya.\n\n[p2] Mang theo chút mong chờ, 洛珈 tiếp tục xem thông tin trên bảng điều khiển.' });
        onEvent({ type: 'done', usage: { input_tokens: 20, output_tokens: 30 } });
      } else {
        // Repair request should only include p2 and carry the plan glossary!
        assert.match(req.instructions, /洛珈 → Lạc Già/);
        assert.match(req.text, /\[p2\]/);
        assert.equal(req.text.includes('[p1]'), false);
        onEvent({ type: 'delta', text: '[p2] Mang theo chút mong chờ, Lạc Già tiếp tục xem thông tin trên bảng điều khiển.' });
        onEvent({ type: 'done' });
      }
    }
  };
  const events = [];
  await harness.run(connection, e => events.push(e));
  assert.equal(calls, 2);
  const patch = events.find(e => e.type === 'paragraphUpdate');
  assert.ok(patch);
  assert.equal(patch.paragraph.id, 'p2');
  assert.equal(patch.paragraph.runs[0].text, '\u3000\u3000Mang theo chút mong chờ, Lạc Già tiếp tục xem thông tin trên bảng điều khiển.');
  assert.equal(events.at(-1).type, 'done');
});

test('Harness run detects leaked CJK in text mode and emits replace event; graceful on repair failure', async () => {
  const input = {
    text: '夜色渐深。\n带着一丝期盼，洛珈继续观看面板上的信息。',
    instructions: 'Dịch',
    model: 'test-model'
  };
  const harness = createTranslationHarness(input);
  let calls = 0;
  const connection = {
    async translate(_req, onEvent) {
      calls++;
      if (calls === 1) {
        onEvent({ type: 'delta', text: '<<<PLAN>>>\n- 洛珈 → Lạc Già\n<<<END_PLAN>>>\n<<<TRANSLATION>>>\nĐêm dần khuya.\nMang theo chút mong chờ, 洛珈 tiếp tục xem thông tin.' });
        onEvent({ type: 'done' });
      } else {
        onEvent({ type: 'delta', text: '[p1] Mang theo chút mong chờ, Lạc Già tiếp tục xem thông tin.' });
        onEvent({ type: 'done' });
      }
    }
  };
  const events = [];
  await harness.run(connection, e => events.push(e));
  assert.equal(calls, 2);
  const replaced = events.find(e => e.type === 'replace');
  assert.ok(replaced);
  assert.equal(replaced.text, 'Đêm dần khuya.\nMang theo chút mong chờ, Lạc Già tiếp tục xem thông tin.');
  assert.equal(events.at(-1).type, 'done');

  // If repair fails transiently, already-streamed translation still finishes cleanly.
  const harness2 = createTranslationHarness(input);
  let c2 = 0;
  const events2 = [];
  await harness2.run({
    async translate(_req, onEvent) {
      c2++;
      if (c2 === 1) {
        onEvent({ type: 'delta', text: 'Đêm dần khuya.\nMang theo chút mong chờ, 洛珈 tiếp tục xem.' });
        onEvent({ type: 'done' });
      } else {
        throw new Error('rate limited');
      }
    }
  }, e => events2.push(e));
  assert.equal(c2, 2);
  assert.equal(events2.at(-1).type, 'done');
});
