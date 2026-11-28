const $ = id => document.getElementById(id);
let state = {}, translating = false, loadingModels = false;
function notice(message, error = false) { $('notice').textContent = message; $('notice').className = error ? 'error' : ''; }
function controls() {
  const ready = state.enabled && !state.expired && !state.retryable && !translating;
  $('translate').disabled = !ready || !$('model').value || loadingModels;
  $('reload').disabled = (!ready && !state.retryable) || translating || loadingModels;
  $('model').disabled = !ready || loadingModels;
  $('connect').disabled = translating;
  $('copy').disabled = translating || !$('output').value;
}
async function api(path, data) {
  const response = await fetch(path, data === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const result = await response.json();
  if (!response.ok) throw Error(result.error + (result.code ? ` (${result.code})` : ''));
  return result;
}
async function status() {
  const wasRetryable = state.retryable;
  state = await api('/api/status');
  $('account').textContent = state.connected ? `Đã kết nối${state.email ? ': ' + state.email : ''}` : 'Chưa kết nối ChatGPT';
  $('connection-note').textContent = !state.connected ? 'Dùng hạn mức gói ChatGPT nếu tài khoản và ứng dụng được cho phép.' :
    state.retryable ? 'Tạm thời chưa gia hạn được phiên. Kiểm tra mạng, chờ 30 giây rồi bấm Tải lại model.' :
    state.expired ? 'Phiên đã hết hạn. Bấm kết nối lại để tiếp tục.' :
    state.enabled ? 'Đã được cấp quyền dùng hạn mức ChatGPT. Yêu cầu dịch thực tế sẽ xác minh quyền model.' :
    'Đăng nhập thành công nhưng chưa được cấp quyền dùng hạn mức ChatGPT.';
  $('connect').textContent = state.connected ? 'Kết nối lại ChatGPT' : 'Continue with ChatGPT';
  if (state.error) notice(state.error, true);
  else if (wasRetryable) notice('Đã gia hạn phiên ChatGPT. Bạn có thể tiếp tục dịch.');
  controls();
}
async function models() {
  loadingModels = true; controls();
  try {
    const { models } = await api('/api/models');
    $('model').replaceChildren();
    if (!models.length) { $('model').add(new Option('Chưa có model được trả về', '')); notice('Không tìm thấy model. Chưa thể xác nhận đường kết nối này.', true); }
    for (const m of models) $('model').add(new Option(m.name, m.slug));
  } finally { loadingModels = false; controls(); }
}
$('connect').onclick = async () => {
  $('connect').disabled = true; notice('Đang mở trang đăng nhập chính thức của OpenAI…');
  try { const { url } = await api('/api/connect', {}); window.location.assign(url); }
  catch (e) { notice(e.message, true); controls(); }
};
$('reload').onclick = async () => {
  loadingModels = true; controls();
  try { await status(); if (state.enabled && !state.expired && !state.retryable) await models(); }
  catch (e) { notice(e.message, true); }
  finally { loadingModels = false; controls(); }
};
$('model').onchange = controls;
$('translate').onclick = async () => {
  if (translating) return;
  translating = true; controls(); $('output').value = ''; $('usage').textContent = 'Đang dịch…'; notice('Đang dùng hạn mức ChatGPT để dịch đoạn văn.');
  let reader;
  try {
    const response = await fetch('/api/translate', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: $('source').value, instructions: $('prompt').value, model: $('model').value }) });
    if (!response.ok) { const result = await response.json(); throw Error(result.error); }
    reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = '', completed = false;
    while (true) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let pos;
      while ((pos = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, pos); buffer = buffer.slice(pos + 1); if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event.type === 'delta') $('output').value += event.text;
        if (event.type === 'error') throw Error(event.message + (event.code ? ` (${event.code})` : ''));
        if (event.type === 'done') {
          completed = true;
          const u = event.usage;
          $('usage').textContent = u ? `Hoàn tất · ${u.input_tokens ?? '—'} token vào · ${u.output_tokens ?? '—'} token ra. Đây không phải số tiền bị tính phí.` : 'Đã nhận bản dịch hoàn chỉnh.';
        }
      }
      if (done) break;
    }
    if (!completed) throw Error('Kết nối dừng trước khi bản dịch hoàn tất.');
    notice('Dịch thành công qua kết nối ChatGPT. Bạn có thể đọc, kiểm tra và sao chép bản dịch.');
  } catch (e) { notice(e.message, true); $('usage').textContent = 'Chưa hoàn tất; nội dung hiển thị có thể chỉ là một phần.'; }
  finally {
    if (reader) await reader.cancel().catch(() => {});
    translating = false;
    try { await status(); } catch { controls(); }
  }
};
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('output').value); notice('Đã sao chép bản dịch.'); }
  catch { notice('Không truy cập được clipboard. Hãy chọn và sao chép nội dung trong ô bản dịch.', true); }
};
status().then(() => state.enabled && !state.expired ? models() : null).catch(e => notice(e.message, true));

$('pair-code').onclick = async () => {
  $('pair-code').disabled = true;
  try {
    const { code, expiresAt } = await api('/api/extension-code', {});
    $('pair-value').value = code; $('copy-pair').disabled = false;
    $('pair-note').textContent = `Mã dùng một lần, hết hạn lúc ${new Date(expiresAt).toLocaleTimeString('vi-VN')}. Chỉ dán vào cài đặt extension Inkport.`;
  } catch (e) { notice(e.message, true); }
  finally { $('pair-code').disabled = false; }
};
$('copy-pair').onclick = async () => {
  try { await navigator.clipboard.writeText($('pair-value').value); $('pair-note').textContent = 'Đã sao chép. Dán mã vào cài đặt extension Inkport; không chia sẻ mã này.'; }
  catch { $('pair-value').select(); $('pair-note').textContent = 'Mã đã được chọn. Nhấn Ctrl/Cmd+C để sao chép.'; }
};
