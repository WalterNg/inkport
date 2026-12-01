const byId = id => document.getElementById(id);
let polling = false, latestState = null, pairingExpiresAt = 0, statusRevision = 0, latestRevision = 0, pairingRevision = 0;
const pending = new Set();
function renderState(state, revision = latestRevision) {
  latestState = state; latestRevision = revision;
  const accountReady = Boolean(state.connected && state.enabled && !state.expired && !state.error);
  const paired = Boolean(state.paired), ready = state.ready === true;
  const completed = Number(accountReady) + Number(paired);
  byId('status').textContent = state.error || (state.pending ? 'Đang chờ hoàn tất đăng nhập trong trình duyệt…' : state.connected ? (accountReady ? `Đã kết nối${state.email ? ': ' + state.email : ''}` : 'Phiên chưa sẵn sàng. Kiểm tra quyền hoặc đăng nhập lại.') : 'Chưa đăng nhập ChatGPT.');
  if (pairingExpiresAt && (Date.now() >= pairingExpiresAt || (revision >= pairingRevision && !state.pendingPairing))) {
    byId('code').textContent = ''; pairingExpiresAt = 0;
  }
  byId('paired').textContent = paired ? 'Đã ghép: InkPort trên máy này.' : state.pendingPairing ? 'Đang chờ ghép extension bằng mã.' : 'Chưa ghép extension.';
  byId('setup-count').textContent = `(hoàn tất ${completed}/2)`;
  byId('setup-progress').value = completed;
  for (const [id, complete, number] of [['account-indicator', accountReady, '1'], ['extension-indicator', paired, '2']]) {
    byId(id).classList.toggle('complete', complete); byId(id).textContent = complete ? '' : number;
  }
  byId('connect').textContent = state.connected ? 'Đổi tài khoản' : 'Đăng nhập ChatGPT';
  byId('connect').disabled = pending.has('connect') || Boolean(state.pending) || !ready;
  byId('pair').disabled = pending.has('pair') || !ready;
  byId('logout').disabled = pending.has('logout') || (!state.connected && !state.pending && !state.deletionPending);
  byId('unpair').disabled = pending.has('unpair') || (!paired && !state.pendingPairing);
  byId('manage-extension').textContent = paired ? 'Quản lý extension' : 'Ghép extension';
  byId('resetSession').hidden = state.ready !== false;
  // Không ghi đè thao tác công tắc khi lời gọi OS vẫn chưa hoàn tất.
  if (!pending.has('startup')) byId('startup').checked = Boolean(state.startup);
  byId('backend-indicator').className = 'step-indicator ' + (ready ? 'complete' : 'error');
  byId('backend-indicator').textContent = ready ? '' : '!';
  byId('backend-title').textContent = ready ? 'Đang hoạt động' : 'Cần kiểm tra kết nối';
  byId('backend-description').textContent = ready ? 'Backend kết nối bình thường' : state.error || 'Backend chưa sẵn sàng. Hãy kết nối lại.';
  byId('welcome-text').textContent = accountReady && paired ? 'InkPort đã sẵn sàng hỗ trợ bạn dịch chương.' : 'Kết nối ChatGPT và ghép extension để bắt đầu dịch chương.';
}
async function refreshStatus() {
  if (polling) return;
  polling = true;
  const revision = ++statusRevision;
  try { renderState(await window.inkport.status(), revision); }
  catch (error) {
    renderState({ ...latestState, ready:false, error:error.message });
    byId('backend-title').textContent = 'Mất kết nối'; byId('backend-description').textContent = error.message;
    byId('backend-indicator').className = 'step-indicator error'; byId('backend-indicator').textContent = '!';
  } finally { polling = false; }
}
for (const method of ['connect','pair','logout','unpair','retry','resetSession','quit','minimize','hide']) {
  byId(method).onclick = async () => {
    if (pending.has(method)) return;
    const button = byId(method); pending.add(method); button.disabled = true; if (!['minimize','hide'].includes(method)) byId('notice').textContent = '';
    try {
      const result = await window.inkport[method]();
      if (method === 'pair') {
        pairingRevision = statusRevision + 1; pairingExpiresAt = result.expiresAt; byId('code').textContent = result.code;
        const expiresText = new Date(result.expiresAt).toLocaleTimeString('vi-VN');
        byId('notice').textContent = 'Mã có hiệu lực đến ' + expiresText + '.';
        navigator.clipboard?.writeText?.(result.code).then(() => {
          byId('notice').textContent = 'Đã sao chép! Mã có hiệu lực đến ' + expiresText + '.';
        }).catch(() => {});
      }
      if (method === 'unpair' || method === 'logout') byId('code').textContent = '';
      if (result?.message) byId('notice').textContent = result.message;
      await refreshStatus();
    } catch (error) { byId('notice').textContent = error.message; }
    finally { pending.delete(method); button.disabled = false; if (latestState) renderState(latestState); }
  };
}
for (const [button, panel] of [['open-extension','extension-help'], ['manage-extension','pairing-panel']]) {
  byId(button).onclick = () => {
    const content = byId(panel); content.hidden = !content.hidden;
    byId(button).setAttribute('aria-expanded', String(!content.hidden));
    if (!content.hidden) content.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
}
byId('startup').onchange = async event => {
  const checkbox = event.target; pending.add('startup'); checkbox.disabled = true;
  try { const result = await window.inkport.startup(checkbox.checked); checkbox.checked = result.enabled; }
  catch (error) { byId('notice').textContent = error.message; }
  finally { pending.delete('startup'); checkbox.disabled = false; await refreshStatus(); }
};
refreshStatus(); setInterval(refreshStatus, 2000);
