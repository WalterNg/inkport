const byId = id => document.getElementById(id);
async function send(type, extra = {}) {
  const result = await chrome.runtime.sendMessage({ type, ...extra });
  if (!result || result.error) throw Error(result?.error || 'Không nhận được phản hồi.');
  return result;
}
async function status() {
  try {
    const result = await send('pairingStatus');
    byId('status').textContent = !result.paired ? 'Chưa ghép ứng dụng Inkport.' : result.status.enabled && !result.status.expired ? 'Đã ghép · ChatGPT sẵn sàng.' : 'Đã ghép · Mở Inkport để kiểm tra đăng nhập.';
  } catch (error) { byId('status').textContent = error.message; }
}
byId('pair').onclick = async () => {
  byId('pair').disabled = true;
  try { await send('pair', { code: byId('code').value }); byId('code').value = ''; byId('notice').textContent = 'Đã ghép. Mở trang chương HTTP(S), bấm biểu tượng Inkport.'; await status(); }
  catch (error) { byId('notice').textContent = error.message + ' Hãy mở Inkport và tạo mã mới.'; }
  finally { byId('pair').disabled = false; }
};
byId('forget').onclick = async () => {
  try { await send('forgetPairing'); byId('code').value = ''; byId('notice').textContent = 'Đã quên khóa trên trình duyệt. Prompt đã lưu được giữ lại.'; await status(); }
  catch (error) { byId('notice').textContent = error.message; }
};
byId('refresh').onclick = status;
status();
