import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';
const files = await Promise.all(['detector.js', 'region.js', 'panel.js', 'fixtures/chapter.html'].map(path => readFile(new URL(path, import.meta.url), 'utf8')));
function setup() {
  const window = new Window({ url: 'https://novel.example' });
  window.Option = function(text, value) { const option = window.document.createElement('option'); option.textContent = text; option.value = value; return option; };
  window.document.body.innerHTML = files[3]; window.setInterval = () => 1; window.clearInterval = () => {};
  window.eval(files[0]); window.eval(files[1]); window.eval(files[2]);
  let receive; const messages = []; const mounted = window.InkportPanel({ send: message => messages.push(message), onMessage(fn) { receive = fn; }, close() {} });
  const $ = id => mounted.host.shadowRoot.getElementById(id);
  receive({ type: 'status', enabled: true }); receive({ type: 'models', models: [{ slug: 'test', name: 'Test' }] });
  return { window, doc: window.document, mounted, $, messages, receive };
}
test('panel detects without translating and sends exact reviewed source/prompt/model on explicit click', () => {
  const s = setup(); assert.ok(s.$('source').value.includes('“是谁留下的？”')); assert.ok(!s.messages.some(m => m.type === 'translate'));
  s.$('prompt').value = 'Giữ tên 林月'; s.$('translate').click();
  const request = s.messages.find(m => m.type === 'translate'); assert.equal(request.input.text, s.$('source').value); assert.equal(request.input.instructions, 'Giữ tên 林月'); assert.equal(request.input.model, 'test');
  s.receive({ type: 'delta', text: '<b>kết quả</b>' }); assert.equal(s.$('output').value, '<b>kết quả</b>');
  s.receive({ type: 'done' }); assert.match(s.$('notice').textContent, /hoàn chỉnh/); s.mounted.close();
});
test('manual markers reject inverted endpoints and preview matches accepted new range', () => {
  const s = setup(); const paragraphs = s.doc.querySelectorAll('#chapter p:not([hidden])');
  s.$('start').click(); paragraphs[2].click(); assert.equal(s.$('source').value.includes('那天清晨'), false);
  s.$('end').click(); paragraphs[0].click(); assert.match(s.$('notice').textContent, /sau mốc đầu/);
  paragraphs[3].click(); assert.ok(s.$('source').value.startsWith('老人把')); s.mounted.close();
});
test('cancel followed by done unlocks controls while never claiming completion', () => {
  const s = setup(); s.$('translate').click(); s.receive({ type: 'delta', text: 'bản nháp' }); s.$('cancel').click(); s.receive({ type: 'done' });
  assert.equal(s.$('translate').disabled, false); assert.equal(s.$('output').value, 'bản nháp'); assert.match(s.$('notice').textContent, /chưa hoàn tất/); s.mounted.close();
});
test('DOM change blocks stale translation and close removes highlights/markers', async () => {
  const s = setup(); s.doc.querySelector('#chapter p').textContent += ' đổi DOM';
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(s.$('translate').disabled, true); assert.match(s.$('notice').textContent, /Nhận diện lại/);
  s.$('detect').click(); assert.equal(s.$('translate').disabled, false); s.mounted.close();
  assert.equal(s.doc.querySelectorAll('[data-inkport]').length, 0);
});

test('retry failure before first delta preserves edited draft; unrelated failures do not stop translation', () => {
  const s = setup(); s.$('output').value = 'Bản dịch đã sửa'; s.$('translate').click();
  const first = s.messages.find(m => m.type === 'translate');
  s.receive({ type: 'error', operation: 'translate', requestId: first.requestId, message: 'Hết hạn phiên' });
  assert.equal(s.$('output').value, 'Bản dịch đã sửa');
  s.$('translate').click(); const second = s.messages.filter(m => m.type === 'translate').at(-1);
  s.receive({ type: 'error', operation: 'models', requestId: 'old', message: 'Lỗi cũ' });
  assert.equal(s.$('cancel').disabled, false);
  s.receive({ type: 'delta', requestId: second.requestId, text: 'Bản mới' });
  s.receive({ type: 'done', requestId: second.requestId });
  assert.equal(s.$('output').value, 'Bản mới'); assert.equal(s.$('translate').disabled, false); s.mounted.close();
});

test('nested paragraph endpoint prefers paragraph instead of ancestor direct text', () => {
  const s = setup();
  s.doc.querySelector('#chapter').innerHTML = '<div>开头。<p>中间段落。</p>结尾。</div><p>最后。</p>';
  s.$('detect').click(); s.$('start').click(); s.doc.querySelector('#chapter div p').click();
  s.$('end').click(); s.doc.querySelector('#chapter div p').click();
  assert.equal(s.$('source').value, '中间段落。'); s.mounted.close();
});
