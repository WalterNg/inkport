import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';
const app = await readFile(new URL('../../packages/backend/public/app.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../../packages/backend/public/index.html', import.meta.url), 'utf8');
const tick = () => new Promise(r => setImmediate(r));
test('Trang backend cho thử lại lỗi gia hạn và khôi phục model/Dịch mà không đăng nhập', async t => {
  const window = new Window({ url: 'http://127.0.0.1:1455/' }); t.after(() => window.happyDOM.abort());
  window.document.body.innerHTML = html;
  window.Option = function(text, value) { const option = window.document.createElement('option'); option.textContent = text; option.value = value; return option; };
  let fail = true; const calls = [];
  window.fetch = async path => {
    calls.push(path);
    return { ok: true, json: async () => path === '/api/status' ? { connected: true, enabled: true, expired: fail, retryable: fail, error: fail ? 'Thử lại sau 30 giây' : null } : { models: [{ name: 'Test', slug: 'test' }] } };
  };
  window.eval(app); await tick();
  const $ = id => window.document.getElementById(id);
  assert.equal($('translate').disabled, true); assert.equal($('reload').disabled, false);
  assert.match($('connection-note').textContent, /Tạm thời/);
  fail = false; $('reload').click(); await tick(); await tick();
  assert.equal($('model').disabled, false);
  $('model').value = 'test'; $('model').dispatchEvent(new window.Event('change'));
  assert.equal($('translate').disabled, false); assert.equal($('model').value, 'test');
  assert.match($('notice').textContent, /Đã gia hạn/);
  assert.deepEqual(calls, ['/api/status', '/api/status', '/api/models']);
});
