import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';
const files = await Promise.all(['detector.js', 'region.js', 'panel.js', 'fixtures/chapter.html'].map(path => readFile(new URL(path, import.meta.url), 'utf8')));
function setup({ production = false, loadPrompts = true } = {}) {
  const window = new Window({ url: 'https://novel.example' });
  window.Option = function(text, value) { const option = window.document.createElement('option'); option.textContent = text; option.value = value; return option; };
  window.document.body.innerHTML = files[3]; window.setInterval = () => 1; window.clearInterval = () => {};
  window.eval(files[0]); window.eval(files[1]); window.eval(files[2]);
  const region = window.InkportRegion();
  let receive; const messages = []; const mounted = window.InkportPanel({ send: message => messages.push(message), onMessage(fn) { receive = fn; }, close() {} }, { production, region });
  const $ = id => mounted.host.shadowRoot.getElementById(id);
  if (loadPrompts) receive({ type: 'prompts', prompts: {} });
  receive({ type: 'status', enabled: true }); receive({ type: 'models', models: [{ slug: 'test', name: 'Test' }] });
  return { window, doc: window.document, mounted, $, messages, receive, region };
}
function selectPrompt(s, name, prompt) {
  s.receive({ type: 'prompts', prompts: { [name]: prompt } });
  s.$('saved').value = name; s.$('saved').dispatchEvent(new s.window.Event('change'));
}
test('panel detects without translating and sends exact reviewed source/prompt/model on explicit click', () => {
  const s = setup(); assert.ok(s.$('source').value.includes('“是谁留下的？”')); assert.ok(!s.messages.some(m => m.type === 'translate'));
  selectPrompt(s, 'Giữ tên', 'Giữ tên 林月'); s.$('translate').click();
  const request = s.messages.find(m => m.type === 'translate'); assert.equal(request.input.text, s.$('source').value); assert.equal(request.input.instructions, 'Giữ tên 林月'); assert.equal(request.input.model, 'test');
  s.receive({ type: 'delta', text: '<b>kết quả</b>' }); assert.equal(s.$('output').value, '<b>kết quả</b>');
  s.receive({ type: 'done' }); assert.match(s.$('notice').textContent, /hoàn chỉnh/); s.mounted.close();
});
test('manual markers reject inverted endpoints and preview matches accepted new range', () => {
  const s = setup(); const paragraphs = s.doc.querySelectorAll('#chapter p:not([hidden])');
  s.region.command('start'); paragraphs[2].click(); assert.equal(s.$('source').value.includes('那天清晨'), false);
  const before = s.$('source').value; s.region.command('end'); paragraphs[0].click(); assert.equal(s.$('source').value, before);
  paragraphs[3].click(); assert.ok(s.$('source').value.startsWith('老人把')); s.mounted.close();
});
test('cancel followed by done unlocks controls while never claiming completion', () => {
  const s = setup(); s.$('translate').click(); s.receive({ type: 'delta', text: 'bản nháp' }); s.$('cancel').click(); s.receive({ type: 'done' });
  assert.equal(s.$('translate').disabled, false); assert.equal(s.$('output').value, 'bản nháp'); assert.equal(s.$('notice').textContent, 'Đã hủy. Bản nháp được giữ.'); assert.equal(s.$('notice').className, 'notice warning'); s.mounted.close();
});
test('DOM change blocks stale translation and close removes highlights/markers', async () => {
  const s = setup(); s.doc.querySelector('#chapter p').textContent += ' đổi DOM';
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(s.$('translate').disabled, true); assert.equal(s.$('source').value, '');
  await new Promise(resolve => setTimeout(resolve, 350)); assert.equal(s.$('translate').disabled, false); s.mounted.close();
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
  s.region.command('detect'); s.region.command('start'); s.doc.querySelector('#chapter div p').click();
  s.region.command('end'); s.doc.querySelector('#chapter div p').click();
  assert.equal(s.$('source').value, '中间段落。'); s.mounted.close();
});


test('Trạng thái ở trên hàng nút; copy dạng icon nằm trong từng ô phẳng', t => {
  const s = setup(); t.after(() => s.mounted.close());
  assert.ok(s.$('notice').compareDocumentPosition(s.$('actions')) & 4);
  for (const [button, field] of [['copy-source', 'source'], ['copy', 'output']]) {
    assert.equal(s.$(button).parentElement, s.$(field).parentElement);
    assert.ok(s.$(button).parentElement.classList.contains('text-editor'));
    assert.equal(s.$(button).textContent.trim(), '');
    assert.equal(s.$(field).closest('.card'), null);
    assert.ok(s.$(button).getAttribute('aria-label').includes('Sao chép'));
  }
  assert.equal(s.$('region').textContent, `${s.$('source').value.length} ký tự`);
  assert.equal(s.$('region-notice'), null);
  assert.equal(s.$('notice').textContent, '');
  for (const id of ['series', 'save', 'prompt', 'edit-region']) assert.equal(s.$(id), null);
  assert.equal(s.$('template-new'), null);
  assert.equal(s.$('templates-heading').textContent, 'Prompt của bạn');
  assert.equal(s.$('templates-heading').closest('.card'), null);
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
  s.$('output').value = 'Nháp của tôi'; selectPrompt(s, 'Prompt riêng', 'Hướng dẫn riêng');
  s.$('template-name').value = 'Nháp mẫu'; s.$('template-body').value = 'Nội dung chưa lưu';
  s.$('settings-tab').click();
  assert.equal(s.$('translation-view').hidden, true); assert.equal(s.$('settings-view').hidden, false);
  assert.equal(s.$('settings-tab').getAttribute('aria-selected'), 'true');
  s.$('collapse').click(); assert.equal(s.$('collapse').getAttribute('aria-expanded'), 'false');
  s.$('collapse').click(); assert.equal(s.$('settings-view').hidden, false);
  s.$('settings-tab').dispatchEvent(new s.window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
  assert.equal(s.$('translation-tab').getAttribute('aria-selected'), 'true');
  assert.equal(s.$('translation-view').hidden, false); assert.equal(s.$('translation-result').hidden, false);
  assert.equal(s.$('output').value, 'Nháp của tôi'); assert.equal(s.$('saved').value, 'Prompt riêng');
  assert.equal(s.$('template-name').value, 'Nháp mẫu'); assert.equal(s.$('template-body').value, 'Nội dung chưa lưu'); assert.equal(s.$('model').value, 'test');
  assert.equal(s.messages.some(message => message.type === 'translate'), false);
});

test('Cài đặt ẩn điều khiển dịch; quay lại vẫn hủy được tác vụ đang chạy', t => {
  const s = setup(); t.after(() => s.mounted.close());
  s.$('translate').click(); s.$('settings-tab').click();
  assert.equal(s.$('translation-controls').hidden, true); assert.equal(s.$('cancel').disabled, false);
  s.$('translation-tab').click(); assert.equal(s.$('translation-controls').hidden, false);
  s.$('cancel').click(); assert.equal(s.messages.at(-1).type, 'cancel');
});

test('Xem thêm prompt mở Cài đặt và đưa focus tới tên prompt mẫu', t => {
  const s = setup(); t.after(() => s.mounted.close());
  s.$('more-prompts').click(); assert.equal(s.$('settings-view').hidden, false);
  assert.equal(s.mounted.host.shadowRoot.activeElement, s.$('template-name'));
  assert.equal(s.messages.some(message => message.type === 'translate'), false);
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

test('Thay vùng nguồn vẫn cập nhật panel mà không cần công cụ trong Cài đặt', t => {
  const s = setup(); t.after(() => s.mounted.close());
  const node = s.doc.querySelector('#chapter p').firstChild;
  const range = s.doc.createRange(); range.setStart(node, 8); range.setEnd(node, 25);
  const selection = s.window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
  const expected = selection.toString();
  const event = new s.window.PointerEvent('pointerdown', { bubbles: true, cancelable: true });
  s.$('settings-tab').dispatchEvent(event); assert.equal(event.defaultPrevented, true); s.$('settings-tab').click();
  s.region.command('selection');
  assert.equal(s.$('source').value, expected); assert.equal(s.$('settings-view').hidden, false);
});


test('Tạo prompt mẫu chỉ cập nhật dropdown sau xác nhận lưu và chọn mẫu vừa tạo', t => {
  const s = setup(); t.after(() => s.mounted.close()); s.$('settings-tab').click();
  s.$('template-name').value = '  Văn học  '; s.$('template-body').value = 'Giữ nguyên tên riêng.\nDịch tự nhiên.';
  s.$('template-create').click();
  const save = s.messages.find(message => message.type === 'promptSave');
  assert.equal(save.name, 'Văn học'); assert.equal(save.prompt, 'Giữ nguyên tên riêng.\nDịch tự nhiên.');
  assert.equal(Array.from(s.$('saved').options).some(option => option.value === 'Văn học'), false);
  s.receive({ type: 'saved', requestId: save.requestId });
  assert.equal(s.$('saved').value, 'Văn học'); assert.equal(s.$('settings-view').hidden, false);
  s.$('translation-tab').click(); s.$('translate').click();
  assert.equal(s.messages.find(message => message.type === 'translate').input.instructions, save.prompt);
});

test('Tên hoặc nội dung mẫu rỗng bị chặn; lỗi lưu giữ nguyên bản nháp', t => {
  const s = setup(); t.after(() => s.mounted.close()); s.$('settings-tab').click();
  s.$('template-name').value = ' '; s.$('template-body').value = 'Nội dung'; s.$('template-create').click();
  assert.equal(s.messages.some(message => message.type === 'promptSave'), false);
  s.$('template-name').value = 'Prompt lỗi'; s.$('template-body').value = ' '; s.$('template-create').click();
  assert.equal(s.messages.some(message => message.type === 'promptSave'), false);
  s.$('template-body').value = 'Bản nháp giữ lại'; s.$('template-create').click();
  const save = s.messages.find(message => message.type === 'promptSave');
  s.receive({ type: 'error', operation: 'promptSave', requestId: save.requestId, message: 'Không ghi được storage' });
  assert.equal(s.$('template-name').value, 'Prompt lỗi'); assert.equal(s.$('template-body').value, 'Bản nháp giữ lại');
  assert.equal(Array.from(s.$('saved').options).some(option => option.value === 'Prompt lỗi'), false);
});

test('Bản nháp Cài đặt không thay prompt đang dùng dịch và mẫu cũ vẫn chọn được', t => {
  const s = setup(); t.after(() => s.mounted.close());
  selectPrompt(s, 'Prompt lưu từ bản trước', 'Hướng dẫn đã lưu');
  s.$('settings-tab').click(); s.$('template-list').value = 'Prompt lưu từ bản trước';
  s.$('template-list').dispatchEvent(new s.window.Event('change'));
  assert.equal(s.$('template-name').value, 'Prompt lưu từ bản trước'); assert.equal(s.$('template-body').value, 'Hướng dẫn đã lưu');
  s.$('template-body').value = 'Chỉnh sửa chưa lưu';
  s.$('translation-tab').click(); s.$('translate').click();
  assert.equal(s.messages.find(message => message.type === 'translate').input.instructions, 'Hướng dẫn đã lưu');
});

test('Tooltip tên in đậm và nội dung nhiều dòng được đưa vào dưới dạng văn bản an toàn', t => {
  const s = setup(); t.after(() => s.mounted.close());
  const name = '<img src=x onerror=alert(1)>', body = '<script>bad()</script>\nGiữ tên 林月.';
  selectPrompt(s, name, body);
  s.$('prompt-picker').dispatchEvent(new s.window.MouseEvent('mouseenter'));
  assert.equal(s.$('prompt-tooltip-name').tagName, 'STRONG');
  assert.equal(s.$('prompt-tooltip-name').textContent, name); assert.equal(s.$('prompt-tooltip-body').textContent, body);
  assert.equal(s.$('prompt-tooltip').querySelector('img,script'), null);
});

test('Tạo mới prompt không làm mất mẫu đã lưu hoặc lựa chọn hiện tại', t => {
  const s = setup(); t.after(() => s.mounted.close()); selectPrompt(s, 'Mẫu đã có', 'Nội dung đã có');
  s.$('settings-tab').click(); s.$('template-name').value = 'Nháp'; s.$('template-body').value = 'Chưa lưu';
  s.$('template-list').value = ''; s.$('template-list').dispatchEvent(new s.window.Event('change'));
  assert.equal(s.$('template-name').value, ''); assert.equal(s.$('template-body').value, '');
  assert.equal(s.$('saved').value, 'Mẫu đã có');
  assert.equal(Array.from(s.$('saved').options).some(option => option.value === 'Mẫu đã có'), true);
});

test('Xác nhận lưu đến muộn không đổi form đã bấm tạo mới', t => {
  const s = setup(); t.after(() => s.mounted.close()); s.$('settings-tab').click();
  s.$('template-name').value = 'Mẫu A'; s.$('template-body').value = 'Nội dung A'; s.$('template-create').click();
  const save = s.messages.find(message => message.type === 'promptSave');
  s.$('template-list').value = ''; s.$('template-list').dispatchEvent(new s.window.Event('change')); s.receive({ type: 'saved', requestId: save.requestId });
  assert.equal(s.$('template-list').value, ''); assert.equal(s.$('template-name').value, ''); assert.equal(s.$('template-body').value, '');
  assert.equal(s.$('saved').value, 'Mẫu A'); assert.equal(s.$('template-create').disabled, false);
});

test('Xác nhận lưu A đến muộn không thay mẫu B đang chỉnh', t => {
  const s = setup(); t.after(() => s.mounted.close());
  s.receive({ type: 'prompts', prompts: { 'Mẫu A': 'A cũ', 'Mẫu B': 'Nội dung B' } });
  s.$('settings-tab').click(); s.$('template-list').value = 'Mẫu A'; s.$('template-list').dispatchEvent(new s.window.Event('change'));
  s.$('template-body').value = 'A mới'; s.$('template-create').click(); const save = s.messages.find(message => message.type === 'promptSave');
  s.$('template-list').value = 'Mẫu B'; s.$('template-list').dispatchEvent(new s.window.Event('change'));
  s.receive({ type: 'saved', requestId: save.requestId });
  assert.equal(s.$('template-list').value, 'Mẫu B'); assert.equal(s.$('template-name').value, 'Mẫu B'); assert.equal(s.$('template-body').value, 'Nội dung B');
});

test('Cập nhật mẫu chỉ thay nội dung được dùng sau xác nhận, giữ nguyên mẫu khác', t => {
  const s = setup(); t.after(() => s.mounted.close());
  s.receive({ type: 'prompts', prompts: { 'Mẫu A': 'A cũ', 'Mẫu B': 'Nội dung B' } });
  s.$('saved').value = 'Mẫu A'; s.$('saved').dispatchEvent(new s.window.Event('change'));
  s.$('settings-tab').click(); s.$('template-list').value = 'Mẫu A'; s.$('template-list').dispatchEvent(new s.window.Event('change'));
  s.$('template-body').value = 'A mới'; s.$('template-create').click(); const save = s.messages.find(message => message.type === 'promptSave');
  assert.equal(s.$('prompt-tooltip-body').textContent, 'A cũ');
  s.receive({ type: 'saved', requestId: save.requestId }); assert.equal(s.$('prompt-tooltip-body').textContent, 'A mới');
  s.$('translation-tab').click(); s.$('translate').click(); assert.equal(s.messages.find(message => message.type === 'translate').input.instructions, 'A mới');
  s.$('saved').value = 'Mẫu B'; s.$('saved').dispatchEvent(new s.window.Event('change')); assert.equal(s.$('prompt-tooltip-body').textContent, 'Nội dung B');
});

test('Tooltip có thể focus để đọc prompt dài; đổi focus bên trong không đóng và Escape trả về dropdown', t => {
  const s = setup(); t.after(() => s.mounted.close()); selectPrompt(s, 'Mẫu dài', 'Nội dung nhiều dòng.\n'.repeat(30));
  s.$('saved').focus(); assert.equal(s.$('prompt-tooltip').hidden, false); assert.equal(s.$('prompt-tooltip-body').tabIndex, 0);
  s.$('saved').dispatchEvent(new s.window.FocusEvent('focusout', { bubbles: true, relatedTarget: s.$('prompt-tooltip-body') }));
  assert.equal(s.$('prompt-tooltip').hidden, false); s.$('prompt-tooltip-body').focus();
  assert.equal(s.mounted.host.shadowRoot.activeElement, s.$('prompt-tooltip-body'));
  s.$('prompt-tooltip-body').dispatchEvent(new s.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(s.$('prompt-tooltip').hidden, true); assert.equal(s.mounted.host.shadowRoot.activeElement, s.$('saved'));
});


test('Tiến trình chờ/stream không giả phần trăm; chỉ đầy khi nhận done, đếm đúng ký tự', t => {
  const s = setup(); t.after(() => s.mounted.close());
  assert.equal(s.$('translation-progress-wrap').hidden, true); assert.equal(s.$('output-count').textContent, '0 ký tự');
  s.$('translate').click(); const request = s.messages.find(message => message.type === 'translate').requestId;
  assert.equal(s.$('translation-progress-wrap').hidden, false);
  assert.equal(s.$('translation-progress').hasAttribute('value'), false);
  assert.equal(s.$('output').getAttribute('aria-busy'), 'true');
  s.receive({ type: 'delta', requestId: request, text: 'Xin 😀' });
  assert.equal(s.$('output-count').textContent, '5 ký tự');
  s.receive({ type: 'delta', requestId: request, text: '\n世界' });
  assert.equal(s.$('output-count').textContent, '8 ký tự');
  assert.equal(s.$('translation-progress').hasAttribute('value'), false);
  s.receive({ type: 'done', requestId: request });
  assert.equal(s.$('translation-progress').value, 1); assert.match(s.$('translation-progress-label').textContent, /hoàn tất/);
  assert.equal(s.$('output').getAttribute('aria-busy'), 'false');
  s.$('output').value = 'Đã sửa 😀'; s.$('output').dispatchEvent(new s.window.Event('input'));
  assert.equal(s.$('output-count').textContent, '8 ký tự');
  s.$('output').value = ''; s.$('output').dispatchEvent(new s.window.Event('input'));
  assert.equal(s.$('output-count').textContent, '0 ký tự');
});

test('Hủy dừng progress, giữ bản nháp/count và không báo hoàn tất khi delta/done tới muộn', t => {
  const s = setup(); t.after(() => s.mounted.close()); s.$('translate').click();
  const request = s.messages.find(message => message.type === 'translate').requestId;
  s.receive({ type: 'delta', requestId: request, text: 'Nháp' }); s.$('cancel').click();
  assert.equal(s.$('translation-progress').value, 0); assert.match(s.$('translation-progress-label').textContent, /chưa hoàn tất/);
  assert.equal(s.$('output').getAttribute('aria-busy'), 'false');
  s.receive({ type: 'delta', requestId: request, text: 'không nhận' }); s.receive({ type: 'done', requestId: request });
  assert.equal(s.$('output').value, 'Nháp'); assert.equal(s.$('output-count').textContent, '4 ký tự');
  assert.equal(s.$('translation-progress').value, 0); assert.match(s.$('translation-progress-label').textContent, /chưa hoàn tất/);
});

test('Lỗi sớm giữ nháp/count; retry reset thanh và bỏ qua sự kiện request cũ', t => {
  const s = setup(); t.after(() => s.mounted.close());
  s.$('output').value = 'Bản cũ'; s.$('output').dispatchEvent(new s.window.Event('input'));
  s.$('translate').click(); const first = s.messages.find(message => message.type === 'translate').requestId;
  s.receive({ type: 'error', operation: 'translate', requestId: first, message: 'Hết hạn' });
  assert.equal(s.$('output').value, 'Bản cũ'); assert.equal(s.$('output-count').textContent, '6 ký tự');
  assert.equal(s.$('translation-progress').value, 0); assert.equal(s.$('output').getAttribute('aria-busy'), 'false');
  s.$('translate').click(); const next = s.messages.filter(message => message.type === 'translate').at(-1).requestId;
  assert.equal(s.$('translation-progress').hasAttribute('value'), false);
  for (const type of ['delta', 'done', 'error']) s.receive({ type, operation: type === 'error' ? 'translate' : undefined, requestId: first, text: 'Cũ', message: 'Cũ' });
  assert.equal(s.$('output').value, 'Bản cũ'); assert.equal(s.$('translation-progress').hasAttribute('value'), false);
  s.receive({ type: 'error', operation: 'models', requestId: 'unrelated', message: 'Không liên quan' });
  assert.equal(s.$('translation-progress').hasAttribute('value'), false);
  s.receive({ type: 'delta', requestId: next, text: 'Mới' }); assert.equal(s.$('output-count').textContent, '3 ký tự');
  s.receive({ type: 'done', requestId: next }); assert.equal(s.$('translation-progress').value, 1);
});

test('Vùng nguồn đổi khi dịch dừng tiến trình dù đang mở Cài đặt', async t => {
  const s = setup(); t.after(() => s.mounted.close()); s.$('translate').click();
  s.$('settings-tab').click(); s.doc.querySelector('#chapter p').textContent += ' Nội dung mới';
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(s.$('translation-progress-wrap').hidden, false);
  assert.equal(s.$('translation-progress').value, 0); assert.match(s.$('translation-progress-label').textContent, /Đã hủy/);
  assert.equal(s.$('output').getAttribute('aria-busy'), 'false');
});


test('Lỗi kết nối lúc chưa dịch/sau hoàn tất không tạo trạng thái dịch lỗi giả', t => {
  const s = setup(); t.after(() => s.mounted.close());
  s.receive({ type: 'error', message: 'Mất kết nối' });
  assert.equal(s.$('translation-progress-wrap').hidden, true);
  s.$('translate').click(); const id = s.messages.find(message => message.type === 'translate').requestId;
  s.receive({ type: 'delta', requestId: id, text: 'Xong' }); s.receive({ type: 'done', requestId: id });
  s.receive({ type: 'error', message: 'Mất kết nối' });
  assert.equal(s.$('translation-progress').value, 1); assert.equal(s.$('translation-progress-label').textContent, 'Dịch hoàn tất.');
});

test('Emoji tách hai delta vẫn đếm một ký tự; live status không bị tạo lại mỗi delta', t => {
  const s = setup(); t.after(() => s.mounted.close()); s.$('translate').click();
  const id = s.messages.find(message => message.type === 'translate').requestId;
  s.receive({ type: 'delta', requestId: id, text: '\uD83D' });
  const announcement = s.$('translation-progress-label').firstChild;
  s.receive({ type: 'delta', requestId: id, text: '\uDE00' });
  assert.equal(s.$('output-count').textContent, '1 ký tự');
  assert.equal(s.$('translation-progress-label').firstChild, announcement);
  s.receive({ type: 'done', requestId: id }); assert.equal(s.$('output-count').textContent, '1 ký tự');
});


test('Kho prompt có mặc định sửa được, chỉ dùng bản cập nhật sau xác nhận lưu', t => {
  const s = setup(); t.after(() => s.mounted.close());
  s.receive({ type: 'prompts', prompts: {} }); s.$('settings-tab').click();
  assert.equal(s.$('translation-controls').hidden, true);
  assert.equal(s.$('template-list').value, 'Dịch tiếng Việt');
  assert.equal(s.$('template-name').value, 'Dịch tiếng Việt');
  assert.match(s.$('template-body').value, /Không tự ý gộp đoạn, tách đoạn, thêm hoặc bỏ dòng trống/);
  assert.equal(s.$('template-create').textContent, 'Cập nhật prompt mẫu');
  const original = s.$('prompt-tooltip-body').textContent;
  s.$('template-body').value = 'Dịch và giữ nguyên mọi dòng trống.'; s.$('template-create').click();
  const save = s.messages.find(message => message.type === 'promptSave');
  assert.equal(save.name, 'Dịch tiếng Việt'); assert.equal(s.$('prompt-tooltip-body').textContent, original);
  s.receive({ type: 'saved', requestId: save.requestId });
  assert.equal(s.$('saved').options.length, 1);
  assert.match(s.$('template-notice').textContent, /Đã lưu prompt/);
  s.$('translation-tab').click(); s.$('translate').click();
  assert.equal(s.messages.find(message => message.type === 'translate').input.instructions, save.prompt);
});


test('Prompt tải muộn cập nhật editor chưa sửa nhưng giữ nội dung đang soạn', t => {
  const s = setup(); t.after(() => s.mounted.close()); s.$('settings-tab').click();
  s.receive({ type: 'prompts', prompts: { 'Dịch tiếng Việt': 'Bản đã lưu' } });
  assert.equal(s.$('template-body').value, 'Bản đã lưu');
  s.$('template-body').value = 'Đang chỉnh';
  s.receive({ type: 'prompts', prompts: { 'Dịch tiếng Việt': 'Bản khác' } });
  assert.equal(s.$('template-body').value, 'Đang chỉnh');
});

test('Lỗi lưu prompt vẫn hiện trong Cài đặt khi tác vụ dịch đang chạy', t => {
  const s = setup(); t.after(() => s.mounted.close()); s.$('translate').click(); s.$('settings-tab').click();
  s.$('template-body').value = 'Bản sửa'; s.$('template-create').click();
  const save = s.messages.find(message => message.type === 'promptSave');
  s.receive({ type: 'error', operation: 'promptSave', requestId: save.requestId, message: 'Không lưu được' });
  assert.match(s.$('template-notice').textContent, /Không lưu được/);
  assert.equal(s.$('template-create').disabled, false); assert.equal(s.$('cancel').disabled, false);
});


test('Chờ kho prompt trước khi dịch/lưu, lỗi tải hiện trong Cài đặt và có thể thử lại', t => {
  const s = setup({ loadPrompts: false }); t.after(() => s.mounted.close());
  assert.equal(s.$('translate').disabled, true); s.$('settings-tab').click();
  assert.equal(s.$('template-create').disabled, true);
  s.receive({ type: 'error', operation: 'promptsGet', message: 'storage failed' });
  assert.match(s.$('template-notice').textContent, /storage failed/);
  assert.equal(s.$('prompts-retry').hidden, false); s.$('prompts-retry').click();
  assert.equal(s.messages.at(-1).type, 'promptsGet');
  s.receive({ type: 'prompts', prompts: { 'Dịch tiếng Việt': 'Bản đã sửa' } });
  assert.equal(s.$('template-body').value, 'Bản đã sửa');
  assert.equal(s.$('template-create').disabled, false);
  s.$('translation-tab').click(); s.$('translate').click();
  assert.equal(s.messages.find(message => message.type === 'translate').input.instructions, 'Bản đã sửa');
});

test('DOM như Google Dịch tự cập nhật nguồn mới, giữ nháp/prompt/model và không tự gửi dịch', async t => {
  const s = setup(); t.after(() => s.mounted.close());
  selectPrompt(s, 'Mẫu riêng', 'Giữ xuống dòng');
  s.receive({ type: 'models', models: [{ slug: 'default', name: 'Mặc định' }, { slug: 'chosen', name: 'Đã chọn' }] });
  s.$('model').value = 'chosen'; s.$('output').value = 'Bản dịch đang sửa';
  const paragraph = s.doc.querySelector('#chapter p');
  const original = paragraph.textContent;
  const hidden = s.doc.createElement('span'); hidden.style.display = 'none'; hidden.textContent = original;
  const translated = s.doc.createElement('font'); translated.textContent = 'Nội dung Google Dịch mới. '.repeat(20);
  paragraph.replaceChildren(hidden, translated);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(s.$('translate').disabled, true);
  assert.equal(s.$('source').value, '');
  // Kết nối lại không bật Dịch khi vùng nguồn đang cập nhật.
  s.$('reload').click(); s.receive({ type: 'status', enabled: true });
  s.receive({ type: 'models', models: [{ slug: 'default', name: 'Mặc định' }, { slug: 'chosen', name: 'Đã chọn' }] });
  assert.equal(s.$('source').value, '');
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.ok(s.$('source').value.includes(translated.textContent.trim()));
  assert.ok(!s.$('source').value.includes(original));
  assert.equal(s.$('translate').disabled, false);
  assert.equal(s.doc.querySelectorAll('[data-boundary]').length, 2);
  assert.equal(s.$('output').value, 'Bản dịch đang sửa');
  assert.equal(s.$('saved').value, 'Mẫu riêng'); assert.equal(s.$('model').value, 'chosen');
  assert.equal(s.messages.some(message => message.type === 'translate'), false);
  assert.equal(s.$('detect'), null); assert.equal(s.$('selection'), null);
  s.$('translate').click();
  assert.equal(s.messages.find(message => message.type === 'translate').input.text, s.$('source').value);
});

test('Trang đổi liên tiếp chỉ lấy nguồn sau nhịp cuối; nội dung tải muộn vẫn tự khôi phục', async t => {
  const s = setup(); t.after(() => s.mounted.close());
  const chapter = s.doc.querySelector('#chapter'); chapter.innerHTML = '<p>Đang tải…</p>';
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.equal(s.$('translate').disabled, true);
  assert.equal(s.$('source').value, '');
  chapter.querySelector('p').textContent = 'Bản tạm đủ dài. '.repeat(30);
  await new Promise(resolve => setTimeout(resolve, 180));
  chapter.querySelector('p').textContent = 'Nội dung cuối cùng. '.repeat(30);
  await new Promise(resolve => setTimeout(resolve, 180));
  assert.equal(s.$('source').value, ''); assert.equal(s.$('translate').disabled, true);
  await new Promise(resolve => setTimeout(resolve, 180));
  assert.equal(s.$('source').value, chapter.textContent.trim());
  assert.equal(s.$('translate').disabled, false);
  assert.equal(s.messages.some(message => message.type === 'translate'), false);
});

test('Đổi nguồn khi streaming hủy lượt cũ, bỏ delta muộn rồi tự khôi phục cho lần bấm tiếp', async t => {
  const s = setup(); t.after(() => s.mounted.close()); s.$('translate').click();
  const id = s.messages.find(message => message.type === 'translate').requestId;
  s.receive({ type: 'delta', requestId: id, text: 'Phần đã dịch' });
  s.doc.querySelector('#chapter p').textContent = 'Nguồn thay đổi. '.repeat(30);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(s.messages.some(message => message.type === 'cancel'));
  s.receive({ type: 'delta', requestId: id, text: 'Phần cũ tới muộn' });
  s.receive({ type: 'done', requestId: id });
  assert.equal(s.$('translate').disabled, true);
  assert.equal(s.$('source').value, '');
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.equal(s.$('output').value, 'Phần đã dịch');
  assert.equal(s.$('translate').disabled, false);
  assert.equal(s.messages.filter(message => message.type === 'translate').length, 1);
  assert.match(s.$('translation-progress-label').textContent, /chưa hoàn tất/);
});

test('Đóng bảng lúc chờ cập nhật hủy timer và không tạo lại highlight', async () => {
  const s = setup(); s.doc.querySelector('#chapter p').textContent += ' Nguồn mới';
  await new Promise(resolve => setTimeout(resolve, 10));
  s.mounted.close();
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.equal(s.doc.querySelectorAll('[data-inkport]').length, 0);
});


test('Bình luận ngoài chương đổi liên tục không khiến cập nhật chờ vô hạn', async t => {
  const s = setup(); t.after(() => s.mounted.close());
  const counter = s.doc.createElement('aside'); s.doc.body.append(counter);
  s.doc.querySelector('#chapter p').textContent = 'Nguồn mới sau Google Dịch. '.repeat(30);
  let count = 0; const timer = setInterval(() => { counter.textContent = String(++count); }, 50);
  t.after(() => clearInterval(timer));
  await new Promise(resolve => setTimeout(resolve, 1200));
  assert.ok(s.$('source').value.includes('Nguồn mới sau Google Dịch.'));
  assert.equal(s.$('translate').disabled, false);
});

test('Tự nhận diện lấy thêm đoạn mới ở hai rìa chương', async t => {
  const s = setup(); t.after(() => s.mounted.close()); const chapter = s.doc.querySelector('#chapter');
  const first = s.doc.createElement('p'); first.textContent = 'Đoạn mở đầu mới. '.repeat(20);
  const last = s.doc.createElement('p'); last.textContent = 'Đoạn kết mới. '.repeat(20);
  chapter.prepend(first); chapter.append(last);
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.ok(s.$('source').value.startsWith(first.textContent.trim()));
  assert.ok(s.$('source').value.endsWith(last.textContent.trim()));
});

test('Thay body và đổi trạng thái hiển thị từ html vẫn tự khôi phục', async t => {
  const s = setup(); t.after(() => s.mounted.close());
  const body = s.doc.createElement('body'); body.innerHTML = '<article><p>' + 'Chương trong body mới. '.repeat(30) + '</p></article>';
  s.doc.body.replaceWith(body);
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.equal(s.$('source').value, body.textContent.trim());
  s.doc.documentElement.style.visibility = 'hidden';
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.equal(s.$('translate').disabled, true);
  s.doc.documentElement.style.visibility = '';
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.equal(s.$('source').value, body.textContent.trim());
  assert.equal(s.$('translate').disabled, false);
});


test('Chèn đoạn ngoài vùng đã chỉnh tay không tự mở rộng lựa chọn', async t => {
  const s = setup(); t.after(() => s.mounted.close());
  const node = s.doc.querySelector('#chapter p').firstChild;
  const range = s.doc.createRange(); range.setStart(node, 2); range.setEnd(node, 30);
  const selection = s.window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
  s.region.command('selection'); const reviewed = s.$('source').value;
  const added = s.doc.createElement('p'); added.textContent = 'Đoạn mới ngoài vùng chọn. '.repeat(20);
  s.doc.querySelector('#chapter').append(added);
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.equal(s.$('source').value, reviewed);
  assert.equal(s.$('translate').disabled, false);
});


test('Chương div/BR không bị hủy dịch vì widget cùng cấp đổi node chữ', async t => {
  const s = setup(); t.after(() => s.mounted.close());
  s.doc.body.innerHTML = '<div id="chapter">' + 'Nội dung truyện thứ nhất. '.repeat(20) + '<br>' + 'Đoạn truyện thứ hai. '.repeat(20) + '</div><div id="counter">1</div>';
  await new Promise(resolve => setTimeout(resolve, 350));
  const source = s.$('source').value; s.$('translate').click();
  const cancelCount = s.messages.filter(message => message.type === 'cancel').length;
  s.doc.querySelector('#counter').textContent = '2';
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.equal(s.$('source').value, source);
  assert.equal(s.messages.filter(message => message.type === 'cancel').length, cancelCount);
  assert.equal(s.$('cancel').disabled, false);
});

test('leaving overlay reading mode clears visible page overlay before hiding controls', () => {
  const s=setup({production:true}); s.$('reading-mode').value='overlay'; s.$('reading-mode').onchange(); assert.equal(s.$('overlay-controls').hidden,false);
  s.$('reading-mode').value='text'; s.$('reading-mode').onchange(); assert.equal(s.$('overlay-controls').hidden,true); assert.ok(s.messages.some(message=>message.type==='overlayClear')); s.mounted.close();
});

test('dịch trực tiếp thu gọn, thanh có Dịch/Tạm dừng và tiến độ; chuyển văn bản mở bảng', () => {
  const s=setup({production:true});
  s.$('reading-mode').value='overlay';s.$('reading-mode').onchange();
  const main=s.mounted.host.shadowRoot.querySelector('main');
  assert.equal(main.hidden,true);assert.equal(s.$('quick-translate').hidden,false);
  assert.equal(s.$('quick-translate').disabled,false);
  s.$('quick-translate').click();assert.equal(s.messages.some(m=>m.type==='translate'),false);
  s.$('quick-translate').onclick({isTrusted:true});
  const request=s.messages.find(m=>m.type==='translate');assert.equal(request.input.mode,'overlay');assert.equal(request.input.model,'test');
  assert.equal(s.$('quick-translate').textContent,'Tạm dừng');assert.equal(s.$('reading-mode').disabled,true);
  s.receive({type:'paragraph',requestId:request.requestId,paragraph:{runs:[{text:'Bản dịch'}]},count:1,total:3});
  assert.match(s.$('compact-status').textContent,/1\/3/);
  s.$('quick-translate').click();assert.ok(s.messages.some(m=>m.type==='cancel'));
  assert.equal(s.$('quick-translate').disabled,true);
  s.receive({type:'done',requestId:request.requestId});assert.equal(s.$('quick-translate').textContent,'Dịch tiếp');
  s.$('reading-mode').value='text';s.$('reading-mode').onchange();
  assert.equal(main.hidden,false);assert.equal(s.$('quick-translate').hidden,true);
  assert.equal(s.$('output').value,'');assert.equal(s.$('model').value,'test');s.mounted.close();
});

test('mở rộng từ thanh dịch trực tiếp cho chỉnh cấu hình và giữ chế độ khi thu lại', () => {
  const s=setup({production:true});s.$('reading-mode').value='overlay';s.$('reading-mode').onchange();
  s.$('collapse').click();assert.equal(s.$('collapse').getAttribute('aria-expanded'),'true');
  s.$('collapse').click();assert.equal(s.$('reading-mode').value,'overlay');assert.equal(s.$('quick-translate').hidden,false);
  assert.deepEqual(s.messages.filter(m=>m.type==='layout').map(m=>m.collapsed),[true,false,true]);s.mounted.close();
});

test('thanh ba chế độ chọn bằng biểu tượng, khóa khi dịch và hỗ trợ chế độ truyện tranh', () => {
  const s=setup({production:true});
  assert.equal(s.$('mode-text').getAttribute('aria-pressed'),'true');
  s.$('mode-comic').click();assert.equal(s.$('reading-mode').value,'comic');
  assert.equal(s.$('mode-comic').getAttribute('aria-pressed'),'true');
  assert.equal(s.messages.some(m=>m.type==='comicDetect'),true);
  s.$('mode-overlay').click();assert.equal(s.$('reading-mode').value,'overlay');
  assert.equal(s.$('collapse').getAttribute('aria-expanded'),'false');
  assert.equal(s.$('mode-overlay').getAttribute('aria-pressed'),'true');
  s.$('quick-translate').onclick({isTrusted:true});assert.equal(s.$('mode-text').disabled,true);assert.equal(s.$('mode-comic').disabled,true);
  s.$('mode-text').click();assert.equal(s.$('reading-mode').value,'overlay');
  s.receive({type:'done'});s.$('mode-text').click();assert.equal(s.$('reading-mode').value,'text');
  assert.equal(s.$('collapse').getAttribute('aria-expanded'),'true');assert.equal(s.$('mode-caption'),null);s.mounted.close();
});

test('chế độ truyện tranh nhận diện ảnh, gửi yêu cầu mode comic và cập nhật tiến độ theo trang', () => {
  const s=setup({production:true});
  s.$('mode-comic').click();
  assert.equal(s.$('quick-translate').disabled,true);
  s.receive({type:'comicState',count:4,valid:true,message:'Đã nhận diện 4 trang truyện tranh.'});
  assert.equal(s.$('quick-translate').disabled,false);
  s.$('quick-translate').onclick({isTrusted:true});
  const req=s.messages.find(m=>m.type==='translate');
  assert.equal(req.input.mode,'comic');
  s.receive({type:'comicStart',requestId:req.requestId,count:0,total:4});
  s.receive({type:'comicProgress',requestId:req.requestId,count:2,total:4,pageIndex:1,bubbles:5});
  assert.match(s.$('translation-progress-label').textContent,/Đã dịch 2\/4 trang truyện/);
  // Lỗi từ bộ nhận diện văn bản (region) không được ghi đè thông báo hay hủy dịch truyện tranh
  s.doc.body.innerHTML='';
  s.region.command('detect');
  assert.match(s.$('compact-status').textContent,/Đã dịch 2\/4 trang truyện/);
  assert.equal(s.messages.some(m=>m.type==='cancel'),false);
  s.receive({type:'done',requestId:req.requestId});
  assert.equal(s.$('quick-translate').disabled,true);
  s.mounted.close();
});

test('dịch trực tiếp ẩn hai ô, hiện phần trăm độ che và xóa bản dịch khi về văn bản', () => {
  const s=setup({production:true});s.$('output').value='Bản nháp';
  s.$('mode-overlay').click();s.$('collapse').click();
  assert.equal(s.$('source-section').hidden,true);assert.equal(s.$('translation-result').hidden,true);
  assert.equal(s.$('overlay-off'),null);assert.equal(s.$('overlay-opacity-value').textContent,'94%');
  s.$('overlay-opacity').value='65';s.$('overlay-opacity').oninput();
  assert.equal(s.$('overlay-opacity-value').textContent,'65%');
  assert.equal(s.messages.filter(m=>m.type==='overlaySettings').at(-1).opacity,.65);
  s.$('settings-tab').click();s.$('translation-tab').click();assert.equal(s.$('translation-result').hidden,true);
  s.$('mode-text').click();assert.equal(s.$('source-section').hidden,false);assert.equal(s.$('translation-result').hidden,false);
  assert.equal(s.$('output').value,'');s.mounted.close();
});

test('pause before first paragraph clears prior draft on resume; complete packets accepted while stopping and stale request packets ignored',()=>{
  const s=setup({production:true});s.$('output').value='bản nháp cũ';s.$('mode-overlay').click();
  s.$('quick-translate').onclick({isTrusted:true});const first=s.messages.find(m=>m.type==='translate');
  s.$('cancel').click();s.receive({type:'overlayStart',requestId:first.requestId,count:0,total:3});
  s.receive({type:'error',operation:'translate',requestId:first.requestId,message:'abort'});
  assert.equal(s.$('quick-translate').textContent,'Dịch tiếp');s.$('quick-translate').onclick({isTrusted:true});
  const second=s.messages.filter(m=>m.type==='translate').at(-1);assert.equal(second.resume,true);
  s.receive({type:'paragraph',requestId:first.requestId,paragraph:{runs:[{text:'stale'}]},count:1,total:3});assert.equal(s.$('output').value,'');
  s.$('cancel').click();s.receive({type:'paragraph',requestId:second.requestId,paragraph:{runs:[{text:'đoạn đã xác minh'}]},count:1,total:3});
  assert.equal(s.$('output').value,'đoạn đã xác minh');
  s.receive({type:'error',operation:'translate',requestId:second.requestId,message:'abort'});
  assert.equal(s.$('quick-translate').textContent,'Dịch tiếp');assert.equal(s.$('translation-progress').value,1/3);
  s.$('mode-text').click();assert.equal(s.$('saved').disabled,false);s.$('mode-overlay').click();assert.equal(s.$('quick-translate').textContent,'Dịch');s.mounted.close();
});
test('same-text region identity reset invalidates paused session without automatic inference',()=>{
  const s=setup({production:true});s.$('mode-overlay').click();s.$('quick-translate').onclick({isTrusted:true});
  const first=s.messages.find(m=>m.type==='translate');s.receive({type:'error',operation:'translate',requestId:first.requestId,message:'network'});
  assert.equal(s.$('quick-translate').textContent,'Dịch tiếp');s.region.command('detect');
  assert.equal(s.$('quick-translate').textContent,'Dịch');assert.equal(s.messages.filter(m=>m.type==='translate').length,1);s.mounted.close();
});

test('paused session keeps displayed prompt and model pinned through prompt saves and model refresh',()=>{
  const s=setup({production:true});selectPrompt(s,'Gốc','hướng dẫn gốc');s.$('mode-overlay').click();s.$('quick-translate').onclick({isTrusted:true});
  const first=s.messages.find(m=>m.type==='translate');s.receive({type:'error',operation:'translate',requestId:first.requestId,message:'pause'});
  for(const name of ['Mới','Gốc']){
    s.$('template-name').value=name;s.$('template-body').value='hướng dẫn sửa';s.$('template-create').click();
    const save=s.messages.filter(m=>m.type==='promptSave').at(-1);s.receive({type:'saved',requestId:save.requestId});
    assert.equal(s.$('saved').value,'Gốc');assert.equal(s.$('prompt-tooltip-name').textContent,'Gốc');assert.equal(s.$('prompt-tooltip-body').textContent,'hướng dẫn gốc');
  }
  s.$('reload').click();s.receive({type:'models',models:[{slug:'other',name:'Other'}]});assert.equal(s.$('model').value,'test');assert.equal(s.$('model').selectedOptions[0].textContent,'Test');
  s.$('quick-translate').onclick({isTrusted:true});const resumed=s.messages.filter(m=>m.type==='translate').at(-1);assert.equal(resumed.input.instructions,'hướng dẫn gốc');assert.equal(resumed.input.model,'test');s.mounted.close();
});
test('source reset removes paragraph progress and compact checkpoint while preserving output',()=>{
  const s=setup({production:true});s.$('mode-overlay').click();s.$('quick-translate').onclick({isTrusted:true});
  const first=s.messages.find(m=>m.type==='translate');s.receive({type:'paragraph',requestId:first.requestId,paragraph:{runs:[{text:'giữ lại'}]},count:2,total:5});s.receive({type:'error',operation:'translate',requestId:first.requestId,message:'pause'});
  s.region.command('detect');assert.equal(s.$('translation-progress-wrap').hidden,true);assert.equal(s.$('translation-progress').value,0);assert.equal(s.$('translation-progress-label').textContent,'');assert.equal(s.$('compact-status').textContent,'');assert.equal(s.$('output').value,'giữ lại');s.mounted.close();
});
test('nonproduction overlay preparation failure releases tentative session and configuration',()=>{
  const s=setup();s.region.prepareOverlay=()=>{throw Error('prepare failed')};s.$('mode-overlay').click();s.$('quick-translate').click();
  assert.equal(s.messages.some(m=>m.type==='translate'),false);assert.equal(s.$('quick-translate').textContent,'Dịch');assert.equal(s.$('model').disabled,false);assert.equal(s.$('saved').disabled,false);s.mounted.close();
});

test('leaving direct mode discards paused, completed and failed state without disturbing source/configuration or starting inference', () => {
  for (const outcome of ['paused', 'completed', 'failed']) {
    const s = setup({production:true}); const source = s.$('source').value;
    selectPrompt(s, 'Giữ tên', 'Giữ tên riêng'); s.$('mode-overlay').click();
    s.$('quick-translate').onclick({isTrusted:true}); const first = s.messages.find(m=>m.type==='translate');
    s.receive({type:'paragraph',requestId:first.requestId,paragraph:{runs:[{text:'Bản dịch trực tiếp'}]},count:8,total:99});
    if (outcome === 'paused') s.$('cancel').click();
    s.receive({type:outcome === 'completed' ? 'done' : 'error',operation:'translate',requestId:first.requestId,message:'Lỗi thử nghiệm'});
    s.$('overlay-original').click();
    s.$('mode-text').click();
    assert.equal(s.$('output').value,''); assert.equal(s.$('output-count').textContent,'0 ký tự');
    assert.equal(s.$('notice').textContent,''); assert.equal(s.$('notice').className,'notice'); assert.equal(s.$('compact-status').textContent,'');
    assert.equal(s.$('translation-progress-wrap').hidden,true); assert.equal(s.$('translation-progress').value,0); assert.equal(s.$('translation-progress-label').textContent,'');
    assert.equal(s.$('source').value,source); assert.equal(s.$('model').value,'test'); assert.equal(s.$('saved').value,'Giữ tên');
    assert.equal(s.$('model').disabled,false); assert.equal(s.$('saved').disabled,false); assert.equal(s.$('cancel').disabled,true);
    assert.equal(s.$('overlay-original').getAttribute('aria-pressed'),'false');
    assert.equal(s.messages.filter(m=>m.type==='translate').length,1); assert.ok(s.messages.some(m=>m.type==='overlayClear'));
    s.receive({type:'error',operation:'translate',requestId:first.requestId,message:'packet cũ'}); assert.equal(s.$('notice').textContent,'');
    s.$('translate').onclick({isTrusted:true}); const next=s.messages.filter(m=>m.type==='translate').at(-1); assert.equal(next.resume,false);
    s.receive({type:'delta',requestId:next.requestId,text:'Bản dịch văn bản mới'});
    const beforeLate = {output:s.$('output').value, notice:s.$('notice').textContent, progress:s.$('translation-progress-label').textContent};
    // Lượt thay thế đang chạy: packet cũ không được mở khóa hoặc đổi nội dung.
    s.receive({type:'delta',requestId:next.requestId,text:' đang dịch'});
    const activeOutput=s.$('output').value;
    for(const type of ['paragraph','delta','done','error']) s.receive({type,operation:'translate',requestId:first.requestId,text:'cũ',paragraph:{runs:[{text:'cũ'}]},count:99,total:99,message:'packet cũ'});
    assert.equal(s.$('output').value,activeOutput); assert.equal(s.$('translate').disabled,true); assert.equal(s.$('model').disabled,true); assert.equal(s.$('cancel').disabled,false);
    assert.equal(s.$('notice').textContent,beforeLate.notice); assert.equal(s.$('translation-progress-label').textContent,beforeLate.progress);
    s.receive({type:'done',requestId:next.requestId});
    const notice=s.$('notice').textContent;
    s.receive({type:'error',operation:'translate',requestId:first.requestId,message:'packet cũ sau lượt mới'});
    assert.equal(s.$('notice').textContent,notice); assert.equal(s.$('output').value,'Bản dịch văn bản mới đang dịch');
    s.$('mode-text').click(); assert.equal(s.$('output').value,'Bản dịch văn bản mới đang dịch','same-mode click keeps text draft');
    s.$('mode-overlay').click(); assert.equal(s.$('quick-translate').textContent,'Dịch');
    s.$('quick-translate').onclick({isTrusted:true}); const fresh=s.messages.filter(m=>m.type==='translate').at(-1);
    assert.equal(fresh.resume,false); assert.equal(fresh.input.instructions,'Giữ tên riêng'); assert.equal(fresh.input.model,'test');
    s.receive({type:'overlayStart',requestId:fresh.requestId,count:0,total:99}); assert.equal(s.messages.filter(m=>m.type==='overlaySettings').at(-1).visible,true);
    s.mounted.close();
  }
});

test('mode tooltip warns in yellow only when leaving direct state; clicking proceeds immediately', () => {
  const s=setup({production:true});
  s.$('mode-overlay').click();assert.equal(s.$('mode-text-tooltip').classList.contains('is-warning'),false);
  s.$('quick-translate').onclick({isTrusted:true});const request=s.messages.find(m=>m.type==='translate');
  s.receive({type:'paragraph',requestId:request.requestId,paragraph:{runs:[{text:'Bản dịch dở'}]},count:8,total:99});
  s.$('cancel').click();s.receive({type:'error',operation:'translate',requestId:request.requestId,message:'abort'});
  assert.equal(s.$('mode-text-tooltip').classList.contains('is-warning'),true);
  assert.match(s.$('mode-text-tooltip').textContent,/Đổi chế độ sẽ xóa tiến trình và bản dịch hiện tại/);
  assert.equal(s.$('mode-text-tooltip').getAttribute('role'),'tooltip');
  assert.equal(s.$('mode-overlay-tooltip').classList.contains('is-warning'),false);assert.equal(s.$('mode-comic-tooltip').classList.contains('is-warning'),true);
  s.window.confirm=()=>{throw Error('Không được hỏi xác nhận')};s.$('mode-text').click();
  assert.equal(s.$('reading-mode').value,'text');assert.equal(s.$('output').value,'');assert.equal(s.$('notice').textContent,'');
  assert.equal(s.$('mode-text-tooltip').classList.contains('is-warning'),false);s.mounted.close();
});

test('text to direct mode clears canceled/completed/failed results and warns before switching', () => {
  for (const outcome of ['canceled', 'completed', 'failed']) {
    const s=setup({production:true}); const source=s.$('source').value;
    s.$('translate').onclick({isTrusted:true});const old=s.messages.find(m=>m.type==='translate');
    s.receive({type:'delta',requestId:old.requestId,text:'Kết quả văn bản cũ'});
    if(outcome==='canceled')s.$('cancel').click();
    s.receive({type:outcome==='completed'?'done':'error',operation:'translate',requestId:old.requestId,message:'Lỗi cũ'});
    assert.equal(s.$('mode-overlay-tooltip').classList.contains('is-warning'),true);
    assert.match(s.$('mode-overlay-tooltip').textContent,/Đổi chế độ sẽ xóa/);
    s.$('mode-overlay').click();
    assert.equal(s.$('output').value,'');assert.equal(s.$('output-count').textContent,'0 ký tự');
    assert.equal(s.$('notice').textContent,'');assert.equal(s.$('compact-status').textContent,'');assert.equal(s.$('compact-status').className,'');
    assert.equal(s.$('translation-progress-wrap').hidden,true);assert.equal(s.$('translation-progress-label').textContent,'');
    assert.equal(s.$('quick-translate').textContent,'Dịch');assert.equal(s.$('source').value,source);
    s.receive({type:'error',operation:'translate',requestId:old.requestId,message:'Đã hủy. Bản nháp được giữ.'});
    assert.equal(s.$('compact-status').textContent,'');
    s.$('quick-translate').onclick({isTrusted:true});const fresh=s.messages.filter(m=>m.type==='translate').at(-1);
    assert.equal(fresh.resume,false);assert.equal(fresh.input.mode,'overlay');
    s.mounted.close();
  }
});

test('typing a text result refreshes the discard warning before switching modes', () => {
  const s=setup({production:true});
  assert.equal(s.$('mode-overlay-tooltip').classList.contains('is-warning'),false);
  s.$('output').value='Bản nháp nhập tay';s.$('output').dispatchEvent(new s.window.Event('input'));
  assert.equal(s.$('mode-overlay-tooltip').classList.contains('is-warning'),true);
  s.$('mode-text').click();assert.equal(s.$('output').value,'Bản nháp nhập tay');
  s.$('mode-overlay').click();assert.equal(s.$('output').value,'');assert.equal(s.$('compact-status').textContent,'');s.mounted.close();
});

test('successful region messages preserve unrelated backend error notices', () => {
  const s=setup();
  s.receive({type:'error',operation:'status',message:'Backend unavailable'});
  const before=s.$('notice').textContent;
  s.region.command('start');
  assert.equal(s.$('notice').textContent,before);assert.equal(s.$('notice').classList.contains('error'),true);
  s.mounted.close();
});
