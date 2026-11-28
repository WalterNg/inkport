import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';
const files = await Promise.all(['detector.js', 'region.js', 'panel.js', 'fixtures/chapter.html'].map(path => readFile(new URL(path, import.meta.url), 'utf8')));
function setup({ production = false } = {}) {
  const window = new Window({ url: 'https://novel.example' });
  window.Option = function(text, value) { const option = window.document.createElement('option'); option.textContent = text; option.value = value; return option; };
  window.document.body.innerHTML = files[3]; window.setInterval = () => 1; window.clearInterval = () => {};
  window.eval(files[0]); window.eval(files[1]); window.eval(files[2]);
  let receive; const messages = []; const mounted = window.InkportPanel({ send: message => messages.push(message), onMessage(fn) { receive = fn; }, close() {} }, { production });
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
  s.$('settings-tab').click(); s.$('start').click(); paragraphs[2].click(); assert.equal(s.$('source').value.includes('那天清晨'), false);
  s.$('settings-tab').click(); s.$('end').click(); paragraphs[0].click(); assert.match(s.$('notice').textContent, /sau mốc đầu/);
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


test('Trạng thái ở trên hàng nút; copy nằm trong góc tiêu đề từng ô', t => {
  const s = setup(); t.after(() => s.mounted.close());
  assert.ok(s.$('notice').compareDocumentPosition(s.$('actions')) & 4);
  for (const [button, heading] of [['copy-source', 'source-heading'], ['copy', 'output-heading']]) {
    assert.equal(s.$(button).parentElement, s.$(heading).parentElement);
    assert.ok(s.$(button).getAttribute('aria-label').includes('Sao chép'));
  }
  assert.equal(s.$('source').readOnly, true); assert.equal(s.$('output').readOnly, false);
});

test('Copy riêng từng ô giữ nguyên văn bản kể cả bản dịch đã sửa', async t => {
  const s = setup(); t.after(() => s.mounted.close()); const copied = [];
  Object.defineProperty(s.window.navigator.clipboard, 'writeText', { configurable: true, value: async text => copied.push(text) });
  const original = s.$('source').value;
  s.$('output').value = 'Bản dịch đã sửa\nGiữ nguyên xuống dòng.';
  await s.$('copy-source').onclick(); assert.equal(copied[0], original);
  assert.match(s.$('notice').textContent, /sao chép bản gốc/);
  await s.$('copy').onclick(); assert.equal(copied[1], 'Bản dịch đã sửa\nGiữ nguyên xuống dòng.');
  assert.equal(s.$('source').value, original); assert.match(s.$('notice').textContent, /sao chép bản dịch/);
});

test('Clipboard lỗi chọn đúng ô để sao chép thủ công, giữ nội dung', async t => {
  const s = setup(); t.after(() => s.mounted.close());
  Object.defineProperty(s.window.navigator.clipboard, 'writeText', { configurable: true, value: async () => { throw Error('denied'); } });
  s.$('output').value = 'Bản nháp giữ lại';
  for (const [button, field] of [['copy-source', 'source'], ['copy', 'output']]) {
    const before = s.$(field).value;
    await s.$(button).onclick();
    assert.equal(s.mounted.host.shadowRoot.activeElement, s.$(field));
    assert.equal(s.$(field).selectionStart, 0); assert.equal(s.$(field).selectionEnd, before.length);
    assert.equal(s.$(field).value, before); assert.match(s.$('notice').textContent, /Ctrl\/Cmd\+C/);
  }
});

test('Đổi tab và thu gọn giữ nháp, prompt, model; không gửi yêu cầu dịch', t => {
  const s = setup(); t.after(() => s.mounted.close());
  s.$('output').value = 'Nháp của tôi'; s.$('prompt').value = 'Hướng dẫn riêng'; s.$('series').value = 'Bộ truyện';
  s.$('settings-tab').click();
  assert.equal(s.$('translation-view').hidden, true); assert.equal(s.$('settings-view').hidden, false);
  assert.equal(s.$('settings-tab').getAttribute('aria-selected'), 'true');
  s.$('collapse').click(); assert.equal(s.$('collapse').getAttribute('aria-expanded'), 'false');
  s.$('collapse').click(); assert.equal(s.$('settings-view').hidden, false);
  s.$('settings-tab').dispatchEvent(new s.window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
  assert.equal(s.$('translation-tab').getAttribute('aria-selected'), 'true');
  assert.equal(s.$('translation-view').hidden, false); assert.equal(s.$('translation-result').hidden, false);
  assert.equal(s.$('output').value, 'Nháp của tôi'); assert.equal(s.$('prompt').value, 'Hướng dẫn riêng');
  assert.equal(s.$('series').value, 'Bộ truyện'); assert.equal(s.$('model').value, 'test');
  assert.equal(s.messages.some(message => message.type === 'translate'), false);
});

test('Đang dịch vẫn hủy được khi chuyển sang Cài đặt', t => {
  const s = setup(); t.after(() => s.mounted.close());
  s.$('translate').click(); s.$('settings-tab').click();
  assert.equal(s.$('actions').hidden, false); assert.equal(s.$('cancel').disabled, false);
  s.$('cancel').click(); assert.equal(s.messages.at(-1).type, 'cancel');
});

test('Chỉnh vùng chọn mở công cụ; thao tác nhận diện đưa về bản gốc', t => {
  const s = setup(); t.after(() => s.mounted.close());
  s.$('edit-region').click(); assert.equal(s.$('settings-view').hidden, false);
  s.$('detect').click(); assert.equal(s.$('settings-view').hidden, true); assert.ok(s.$('source').value.length > 0);
});


test('Production thu gọn gửi layout đúng và giữ tab/nháp', t => {
  const s = setup({ production: true }); t.after(() => s.mounted.close());
  s.$('output').value = 'Bản nháp'; s.$('settings-tab').click();
  s.$('collapse').click();
  assert.deepEqual(s.messages.filter(message => message.type === 'layout').map(message => message.collapsed), [true]);
  assert.equal(s.mounted.host.shadowRoot.querySelector('.panel').classList.contains('is-collapsed'), true);
  s.$('collapse').click();
  assert.deepEqual(s.messages.filter(message => message.type === 'layout').map(message => message.collapsed), [true, false]);
  assert.equal(s.$('settings-tab').getAttribute('aria-selected'), 'true');
  assert.equal(s.$('output').value, 'Bản nháp');
});

test('Mở công cụ và lấy vùng bôi đen giữ đúng nguồn đã chọn', t => {
  const s = setup(); t.after(() => s.mounted.close());
  const node = s.doc.querySelector('#chapter p').firstChild;
  const range = s.doc.createRange(); range.setStart(node, 8); range.setEnd(node, 25);
  const selection = s.window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
  const expected = selection.toString();
  const event = new s.window.PointerEvent('pointerdown', { bubbles: true, cancelable: true });
  s.$('settings-tab').dispatchEvent(event); assert.equal(event.defaultPrevented, true); s.$('settings-tab').click();
  s.$('selection').click();
  assert.equal(s.$('source').value, expected); assert.equal(s.$('translation-view').hidden, false);
});
