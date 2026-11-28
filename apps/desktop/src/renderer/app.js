const byId = id => document.getElementById(id);
let polling = false;
async function refreshStatus() {
  if (polling) return;
  polling = true;
  try {
    const state = await window.inkport.status();
    byId('status').textContent = state.error || (state.pending ? 'Đang chờ hoàn tất đăng nhập trong trình duyệt…' : state.connected ? (state.enabled && !state.expired ? `Đã kết nối${state.email ? ' · ' + state.email : ''}` : 'Phiên chưa sẵn sàng. Kiểm tra quyền hoặc đăng nhập lại.') : 'Chưa đăng nhập ChatGPT.');
    byId('paired').textContent = state.paired ? 'Đã ghép extension trên máy này.' : 'Chưa ghép extension.';
    byId('resetSession').hidden = state.ready !== false;
    byId('startup').checked = state.startup;
    byId('logout').disabled = !state.connected && !state.pending && !state.deletionPending;
    byId('unpair').disabled = !state.paired && !state.pendingPairing;
  } catch (error) { byId('status').textContent = error.message; }
  finally { polling = false; }
}
for (const method of ['connect','pair','logout','unpair','retry','resetSession','quit']) {
  byId(method).onclick = async () => {
    const button = byId(method); button.disabled = true; byId('notice').textContent = '';
    try {
      const result = await window.inkport[method]();
      if (method === 'pair') { byId('code').textContent = result.code; byId('notice').textContent = 'Mã có hiệu lực đến ' + new Date(result.expiresAt).toLocaleTimeString('vi-VN') + '.'; }
      if (method === 'unpair' || method === 'logout') byId('code').textContent = '';
      if (result?.message) byId('notice').textContent = result.message;
      await refreshStatus();
    } catch (error) { byId('notice').textContent = error.message; }
    finally { button.disabled = false; }
  };
}
byId('startup').onchange = async event => {
  event.target.disabled = true;
  try { await window.inkport.startup(event.target.checked); } catch (error) { byId('notice').textContent = error.message; }
  finally { event.target.disabled = false; await refreshStatus(); }
};
refreshStatus(); setInterval(refreshStatus, 2000);
