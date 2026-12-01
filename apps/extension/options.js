const byId = id => document.getElementById(id);
const DOWNLOADS = {
  win: {
    label: 'Tải cho Windows (.exe)',
    altLabel: 'Bản Windows (.exe)',
    url: 'https://github.com/WalterNg/inkport/releases/latest/download/InkPort-Windows-x64.exe',
  },
  mac: {
    label: 'Tải cho macOS (.dmg)',
    altLabel: 'Bản macOS (.dmg)',
    url: 'https://github.com/WalterNg/inkport/releases/latest/download/InkPort-macOS-arm64.dmg',
  },
};

let pollTimer = null;

async function send(type, extra = {}) {
  const result = await chrome.runtime.sendMessage({ type, ...extra });
  if (!result || result.error) throw Error(result?.error || 'Không nhận được phản hồi.');
  return result;
}

function setStepDone(num, done) {
  const card = byId(`step-${num}`);
  const badge = byId(`step-${num}-badge`);
  card.classList.toggle('is-done', done);
  badge.textContent = done ? '✓' : String(num);
}

function setupDownloadButtons() {
  const platform = (navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || '').toLowerCase();
  const isMac = platform.includes('mac');
  const primary = isMac ? DOWNLOADS.mac : DOWNLOADS.win;
  const secondary = isMac ? DOWNLOADS.win : DOWNLOADS.mac;
  byId('dl-primary').href = primary.url;
  byId('dl-primary').textContent = primary.label;
  byId('dl-secondary').href = secondary.url;
  byId('dl-secondary').textContent = secondary.altLabel;
}

function renderStatus({ running, paired, accountReady, message }) {
  setStepDone(1, running || paired);
  byId('app-detect').textContent = (running || paired)
    ? 'Đã phát hiện ứng dụng InkPort đang chạy trên máy.'
    : 'Chưa thấy ứng dụng InkPort đang chạy. Hãy tải, cài và mở ứng dụng.';
  byId('app-detect').className = 'step-status ' + ((running || paired) ? 'ok' : '');

  setStepDone(2, paired && accountReady);
  byId('account-status').textContent = paired
    ? (accountReady ? 'Tài khoản ChatGPT đã sẵn sàng.' : 'Hãy mở InkPort để đăng nhập hoặc kiểm tra phiên ChatGPT.')
    : (running ? 'Ứng dụng đã mở — hãy đăng nhập ChatGPT trong cửa sổ InkPort.' : '');
  byId('account-status').className = 'step-status ' + (paired && accountReady ? 'ok' : (paired ? 'warn' : ''));

  setStepDone(3, paired);
  byId('status').textContent = message;
  byId('status').className = 'step-status ' + (paired && accountReady ? 'ok' : (paired ? 'warn' : ''));

  byId('ready-banner').hidden = !(paired && accountReady);

  if (paired && accountReady && pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

async function status() {
  try {
    const result = await send('pairingStatus');
    if (result.paired) {
      const accountReady = Boolean(result.status?.enabled && !result.status?.expired);
      renderStatus({
        running: true,
        paired: true,
        accountReady,
        message: accountReady ? 'Đã ghép · ChatGPT sẵn sàng.' : 'Đã ghép · Mở InkPort để kiểm tra đăng nhập.',
      });
      return;
    }
    const ping = await send('localPing').catch(() => ({ running: false }));
    renderStatus({
      running: Boolean(ping.running),
      paired: false,
      accountReady: false,
      message: ping.running ? 'Đã thấy InkPort — dán mã ghép để hoàn tất.' : 'Chưa ghép ứng dụng InkPort.',
    });
  } catch (error) {
    const ping = await send('localPing').catch(() => ({ running: false }));
    renderStatus({
      running: Boolean(ping.running),
      paired: false,
      accountReady: false,
      message: error.message,
    });
  }
}

byId('pair').onclick = async () => {
  byId('pair').disabled = true;
  try {
    await send('pair', { code: byId('code').value });
    byId('code').value = '';
    byId('notice').textContent = 'Đã ghép thành công! Mở trang truyện HTTP(S) và bấm biểu tượng InkPort.';
    await status();
  } catch (error) {
    byId('notice').textContent = error.message + ' Hãy mở InkPort và tạo mã mới.';
  } finally {
    byId('pair').disabled = false;
  }
};

byId('forget').onclick = async () => {
  try {
    await send('forgetPairing');
    byId('code').value = '';
    byId('notice').textContent = 'Đã quên khóa trên trình duyệt. Prompt đã lưu được giữ lại.';
    if (!pollTimer) pollTimer = setInterval(status, 2500);
    await status();
  } catch (error) {
    byId('notice').textContent = error.message;
  }
};

byId('refresh').onclick = status;
setupDownloadButtons();
status();
pollTimer = setInterval(status, 2500);
