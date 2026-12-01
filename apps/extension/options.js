const byId = id => document.getElementById(id);
let currentConfig = null;

async function send(type, extra = {}) {
  const result = await chrome.runtime.sendMessage({ type, ...extra });
  if (!result || result.error) throw Error(result?.error || 'Không nhận được phản hồi.');
  return result;
}

function showProviderSection(active) {
  for (const radio of document.querySelectorAll('input[name="provider"]')) {
    radio.checked = radio.value === active;
  }
  byId('section-byok').hidden = active !== 'byok';
  byId('section-local').hidden = active !== 'local-bridge';
}

function renderProviderConfig(config) {
  currentConfig = config;
  showProviderSection(config.active);
  byId('byok-preset').value = config.byok.preset;
  byId('byok-base-url').value = config.byok.baseUrl || '';
  byId('byok-model').value = config.byok.model || '';
  byId('byok-api-key').value = '';
  byId('byok-key-state').textContent = config.byok.apiKeySet ? '(Đã lưu key)' : '(Chưa có key)';
  byId('byok-status').textContent = config.active === 'byok'
    ? (config.byok.apiKeySet ? `Đang dùng BYOK · ${config.presets?.[config.byok.preset]?.label || config.byok.preset}` : 'Chưa có API key.')
    : 'Chưa kích hoạt chế độ BYOK.';
}

async function requestHostPermission(baseUrl) {
  if (!chrome.permissions?.request) return true;
  try {
    const origin = new URL(baseUrl).origin + '/*';
    return await chrome.permissions.request({ origins: [origin] });
  } catch {
    return true;
  }
}

async function status() {
  try {
    const result = await send('pairingStatus');
    byId('status').textContent = !result.paired
      ? 'Chưa ghép ứng dụng Inkport.'
      : result.status.enabled && !result.status.expired
        ? 'Đã ghép · ChatGPT sẵn sàng.'
        : 'Đã ghép · Mở Inkport để kiểm tra đăng nhập.';
  } catch (error) {
    byId('status').textContent = error.message;
  }
}

async function loadProvider() {
  try {
    const result = await send('providerGet');
    renderProviderConfig(result.config);
  } catch (error) {
    byId('notice').textContent = error.message;
  }
}

for (const radio of document.querySelectorAll('input[name="provider"]')) {
  radio.addEventListener('change', () => showProviderSection(radio.value));
}

byId('byok-preset').addEventListener('change', () => {
  const preset = currentConfig?.presets?.[byId('byok-preset').value];
  if (!preset) return;
  if (preset.baseUrl) byId('byok-base-url').value = preset.baseUrl;
  if (preset.defaultModel) byId('byok-model').value = preset.defaultModel;
});

byId('byok-save').onclick = async () => {
  byId('byok-save').disabled = true;
  try {
    const baseUrl = byId('byok-base-url').value.trim();
    const granted = await requestHostPermission(baseUrl);
    if (!granted) throw Error('Bạn cần cấp quyền truy cập tên miền API để extension gửi yêu cầu dịch.');
    const result = await send('providerSave', {
      config: {
        active: 'byok',
        byok: {
          preset: byId('byok-preset').value,
          baseUrl,
          model: byId('byok-model').value.trim(),
          apiKey: byId('byok-api-key').value.trim(),
        },
      },
    });
    renderProviderConfig(result.config);
    byId('notice').textContent = 'Đã lưu và chuyển sang chế độ BYOK. Mở trang truyện HTTP(S) và bấm biểu tượng InkPort để dịch.';
  } catch (error) {
    byId('notice').textContent = error.message;
  } finally {
    byId('byok-save').disabled = false;
  }
};

byId('byok-clear').onclick = async () => {
  try {
    const result = await send('providerClearKey', { fallbackLocal: true });
    renderProviderConfig(result.config);
    byId('notice').textContent = 'Đã xóa API key và chuyển về Local Bridge.';
  } catch (error) {
    byId('notice').textContent = error.message;
  }
};

byId('local-activate').onclick = async () => {
  try {
    const result = await send('providerSave', { config: { active: 'local-bridge' } });
    renderProviderConfig(result.config);
    byId('notice').textContent = 'Đã chuyển nguồn dịch sang Local Bridge (ChatGPT trên máy).';
    await status();
  } catch (error) {
    byId('notice').textContent = error.message;
  }
};

byId('pair').onclick = async () => {
  byId('pair').disabled = true;
  try {
    await send('pair', { code: byId('code').value });
    byId('code').value = '';
    const saved = await send('providerSave', { config: { active: 'local-bridge' } });
    renderProviderConfig(saved.config);
    byId('notice').textContent = 'Đã ghép và kích hoạt Local Bridge. Mở trang chương HTTP(S), bấm biểu tượng Inkport.';
    await status();
  } catch (error) {
    byId('notice').textContent = error.message + ' Hãy mở Inkport và tạo mã mới.';
  } finally {
    byId('pair').disabled = false;
  }
};

byId('forget').onclick = async () => {
  try {
    await send('forgetPairing');
    byId('code').value = '';
    byId('notice').textContent = 'Đã quên khóa trên trình duyệt. Prompt đã lưu được giữ lại.';
    await status();
  } catch (error) {
    byId('notice').textContent = error.message;
  }
};

byId('refresh').onclick = status;
loadProvider();
status();
