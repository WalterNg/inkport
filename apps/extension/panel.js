(() => {
  if (globalThis.InkportPanel) return;
  globalThis.InkportPanel = function mount(transport, { region = globalThis.InkportRegion?.(), production = false } = {}) {
    const host = document.createElement('div'); host.dataset.inkport = 'panel';
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;right:16px;top:16px;';
    document.documentElement.append(host); const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style'); style.textContent = `
      :host{color-scheme:light}*{box-sizing:border-box}
      .panel{font:14px/1.5 system-ui;color:#172125;background:#fffdf8;border:1px solid #8a9690;border-radius:16px;box-shadow:0 8px 36px #0004;width:min(448px,calc(100vw - 32px));max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);overflow:auto}
      .panel.is-collapsed{max-height:calc(100vh - 16px);max-height:calc(100dvh - 16px);overflow:hidden}
      header{display:flex;align-items:center;gap:10px;padding:10px 12px;background:#e9f1e8;position:sticky;top:0;z-index:1}
      .brand-icon{display:grid;place-items:center;flex:none;width:38px;height:38px;border-radius:10px;background:#20634c;color:white}.brand-icon svg{width:26px;height:26px}
      .brand{flex:1;min-width:0}.brand strong{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:16px;letter-spacing:-.4px}.brand small{display:block;color:#53615b;font-size:11px}
      main{padding:14px}button,input,select,textarea{font:inherit}button{display:inline-flex;align-items:center;justify-content:center;gap:6px;background:#eaf0e8;color:#163e2e;border:1px solid #b1bdb2;border-radius:8px;padding:8px 10px;cursor:pointer;line-height:1.3}
      button:hover:not(:disabled){background:#e9f1e8;border-color:#20634c}button:disabled{opacity:.45;cursor:default}button.primary{background:#20634c;color:white;border-color:#20634c}button.primary:hover:not(:disabled){background:#163e2e}
      button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid #20634c;outline-offset:2px}
      .icon{width:18px;height:18px;flex:none}.window-button{width:30px;height:32px;padding:0;flex:none;font-size:21px}
      .tabs{display:flex;gap:4px;background:#eff3ed;padding:4px;border-radius:10px;margin-bottom:10px}.tabs button{flex:1;border-color:transparent;background:transparent;padding:9px}.tabs button[aria-selected="true"]{background:#20634c;color:white}
      .intro{display:flex;align-items:flex-start;gap:7px;margin:0 0 14px}.intro .icon{width:16px;height:16px;margin-top:2px}
      .card{padding:14px;border:1px solid #dce2dc;border-radius:12px;box-shadow:0 2px 5px #17212508;margin:0 0 12px;background:#fffdf8}
      .card-heading{display:flex;align-items:center;gap:8px;margin-bottom:12px}.card-heading>.icon{color:#20634c;width:21px;height:21px}.card-heading h2{font-size:16px;line-height:1.4;margin:0;flex:1;min-width:0;letter-spacing:-.2px}.card-heading .muted{font-size:13px;font-weight:400;color:#53615b}
      label{display:block;font-size:12px;color:#53615b}.config-grid{display:grid;grid-template-columns:1fr 1fr 1.1fr;gap:10px;align-items:start;margin-bottom:12px}.config-grid label{min-width:0}
      input,select{display:block;width:100%;min-width:0;padding:8px;border:1px solid #aeb8b3;border-radius:7px;background:white;color:#172125;margin-top:4px;font-size:12px;height:35px}
      .save-row{display:flex;justify-content:flex-end;margin:-3px 0 12px}.save-row button{font-size:11px;padding:5px 8px}
      .prompt-label{display:flex;align-items:center;gap:8px;margin:0 0 8px;font-size:14px;font-weight:650;color:#172125}.prompt-label .icon{color:#20634c}
      textarea{display:block;width:100%;resize:vertical;min-height:94px;padding:10px;border:1px solid #aeb8b3;border-radius:8px;background:white;color:#172125;line-height:1.6}
      #prompt{font-size:13px}#source{min-height:130px}#output{min-height:170px}.copy-button{font-size:11px;padding:5px 7px;flex:none}.copy-button .icon{width:14px;height:14px}
      .source-footer{display:flex;align-items:center;gap:8px;margin-top:8px}.source-footer .note{flex:1;margin:0}.text-button{padding:3px 0;font-size:11px;border:0;background:transparent;flex:none}
      .row{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}.note{font-size:11px;color:#53615b}.settings-help{margin:0 0 12px}.settings-tools{display:grid;grid-template-columns:1fr 1fr;gap:8px}
      #notice{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;margin:14px 0 10px;padding:9px 11px;border:1px solid #dce2dc;border-radius:8px;background:#eff3ed;color:#163e2e}#notice:empty{display:none}#notice.error{background:#ffebdf;color:#85301e;border-color:#e5c4b5}
      .actions{margin:0;gap:8px}.actions button{padding:9px 12px}.actions .primary{min-width:90px}
      .divider{display:flex;align-items:center;gap:10px;margin:16px 8px;color:#20634c}.divider:before,.divider:after{content:"";height:1px;background:#dce2dc;flex:1}.divider span{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:#eff3ed}
      #translation-result .card{margin-bottom:0}[hidden]{display:none!important}
      @media(max-width:380px){.tabs button{font-size:12px;white-space:nowrap}main{padding:10px}.card{padding:11px}.brand strong{font-size:14px}.config-grid{grid-template-columns:1fr 1fr}.config-grid .model-field{grid-column:1/-1}.actions{gap:6px}.actions button{padding:8px}.copy-button span{display:none}.source-footer{align-items:flex-start}.settings-tools{grid-template-columns:1fr}}
    `; shadow.append(style);
    const panel = document.createElement('section'); panel.className = 'panel'; panel.setAttribute('aria-label', 'Inkport'); panel.setAttribute('role', 'dialog');
    const paths = {
      book: '<path d="M12 5c-3-3-7-3-10-1v15c3-2 7-2 10 1 3-3 7-3 10-1V4c-3-2-7-2-10 1Z"/><path d="M12 5v15"/>',
      translate: '<path d="M3 5h12M9 2v3M5 5c1 6 4 9 9 12M13 5c-1 6-4 9-10 12M14 21l4-11 4 11M16 17h4"/>',
      settings: '<path d="m9 3 1-1h4l1 3 3 1 3 1 1 4-2 2-1 3 1 3-3 2-3-1-3 1-2 1-3-3 1-3-1-3-2-2 1-4 3-1Z"/><circle cx="12" cy="12" r="3"/>',
      layers: '<path d="m12 3 10 6-10 6L2 9l10-6ZM2 13l10 6 10-6M2 17l10 6 10-6"/>',
      edit: '<path d="m15 4 5 5M3 21l5-1L21 7a2 2 0 0 0-5-5L3 15v6ZM3 21h18"/>',
      file: '<path d="M14 2H5v20h14V7l-5-5ZM14 2v6h5M8 12h8M8 16h8"/>',
      copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
      play: '<path d="m6 3 15 9-15 9V3Z"/>',
      cancel: '<path d="m6 6 12 12M6 18 18 6"/>',
      link: '<path d="m10 14 4-4M8 16l-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0M16 8l2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0" transform="translate(1 0) scale(.9)"/>',
      down: '<path d="M12 3v18M4 13l8 8 8-8"/>',
      info: '<circle cx="12" cy="12" r="10"/><path d="M12 11v6M12 7v1"/>',
    };
    const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
    panel.innerHTML = `
      <header>
        <span class="brand-icon">${icon('book')}</span>
        <div class="brand"><strong>Inkport · Dịch chương</strong><small>Extension dịch truyện</small></div>
        <button id="collapse" class="window-button" aria-label="Thu gọn" aria-expanded="true">−</button>
        <button id="close" class="window-button" aria-label="Đóng">×</button>
      </header>
      <main>
        <div class="tabs" role="tablist" aria-label="Chức năng Inkport">
          <button id="translation-tab" role="tab" aria-controls="translation-view" aria-selected="true">${icon('translate')} Dịch chương</button>
          <button id="settings-tab" role="tab" aria-controls="settings-view" aria-selected="false" tabindex="-1">${icon('settings')} Cài đặt</button>
        </div>
        <p class="note intro">${icon('info')}<span>Kiểm tra vùng gốc trước khi bấm Dịch. Dùng hạn mức ChatGPT qua backend.</span></p>
        <section id="translation-view" role="tabpanel" aria-labelledby="translation-tab">
          <section class="card" aria-labelledby="config-heading">
            <div class="card-heading">${icon('layers')}<h2 id="config-heading">Cấu hình dịch</h2></div>
            <div class="config-grid">
              <label for="series">Tên bộ<input id="series" placeholder="Tên bộ" maxlength="120"></label>
              <label for="saved">Chọn prompt<select id="saved"><option value="">Chọn prompt</option></select></label>
              <label for="model" class="model-field">Model<select id="model"><option value="">Đang tải…</option></select></label>
            </div>
            <div class="save-row"><button id="save">${icon('edit')} Lưu prompt</button></div>
            <label for="prompt" class="prompt-label">${icon('edit')} Hướng dẫn dịch</label>
            <textarea id="prompt" maxlength="8000">Dịch sang tiếng Việt tự nhiên, giữ đầy đủ nội dung, tên riêng và cách xưng hô nhất quán. Chỉ trả về bản dịch.</textarea>
          </section>
          <section class="card" aria-labelledby="source-heading">
            <div class="card-heading">${icon('file')}<h2 id="source-heading"><label for="source" style="font:inherit;color:inherit">Bản gốc đã chọn</label></h2><button id="copy-source" class="copy-button" aria-label="Sao chép bản gốc" title="Sao chép bản gốc">${icon('copy')}<span>Copy</span></button></div>
            <textarea id="source" readonly></textarea>
            <div class="source-footer"><p id="region" class="note"></p><button id="edit-region" class="text-button">Chỉnh vùng chọn</button></div>
          </section>
        </section>
        <section id="settings-view" role="tabpanel" aria-labelledby="settings-tab" hidden>
          <section class="card" aria-labelledby="settings-heading">
            <div class="card-heading">${icon('settings')}<h2 id="settings-heading">Vùng chọn</h2></div>
            <p class="note settings-help">Nhận diện lại hoặc bôi đen nội dung trên trang để chọn chính xác phần cần dịch. Bạn cũng có thể kéo mốc Đầu / Cuối theo từng từ.</p>
            <div class="settings-tools"><button id="detect">Nhận diện lại</button><button id="selection">Lấy vùng bôi đen</button><button id="start">Chọn mốc đầu</button><button id="end">Chọn mốc cuối</button></div>
          </section>
        </section>
        <div id="notice" role="status" aria-live="polite"></div>
        <div id="actions" class="row actions"><button id="translate" class="primary" disabled>${icon('play')} Dịch</button><button id="cancel" disabled>${icon('cancel')} Hủy</button><button id="reload">${icon('link')} Kết nối lại</button></div>
        <div id="translation-result">
          <div class="divider" aria-hidden="true"><span>${icon('down')}</span></div>
          <section class="card" aria-labelledby="output-heading">
            <div class="card-heading">${icon('file')}<h2 id="output-heading"><label for="output" style="font:inherit;color:inherit">Bản dịch <span class="muted">(có thể sửa)</span></label></h2><button id="copy" class="copy-button" aria-label="Sao chép bản dịch" title="Sao chép bản dịch">${icon('copy')}<span>Copy</span></button></div>
            <textarea id="output"></textarea>
          </section>
        </div>
      </main>`;
    shadow.append(panel); const $ = id => shadow.getElementById(id);
    let regionState = { text: '', count: 0, valid: false }, busy = false, connected = false, modelsReady = false, closed = false, canceled = false, firstDelta = false, prompts = {}, request = 0, translationId = null, checking = false, connectionError = false;
    const pendingSaves = new Map();
    const send = (type, data = {}) => { const requestId = String(++request); transport.send({ type, requestId, ...data }); return requestId; };
    function notice(text, error = false) { $('notice').textContent = text; $('notice').className = error ? 'error' : ''; }
    function controls() { $('translate').disabled = busy || !connected || !regionState.valid || !$('model').value; $('cancel').disabled = !busy; for (const id of ['detect','selection','start','end','model','reload']) $(id).disabled = busy; }
    function readyNotice() { if (checking && connected && modelsReady && !connectionError && !busy) { checking = false; notice('Sẵn sàng. Kiểm tra vùng gốc rồi bấm Dịch.'); } }
    function regionEvent(event) {
      regionState = event; $('source').value = event.text || ''; $('region').textContent = event.valid ? `${event.text.length} ký tự · ${event.count} đoạn. Mốc xanh: đầu / cuối.` : 'Chưa có vùng hợp lệ.';
      if (event.message) notice(event.message, event.error);
      if (busy && !event.valid) { canceled = true; send('cancel'); }
      controls();
    }
    region.onChange(regionEvent);
    $('detect').onclick = () => { region.command('detect'); showTab(false, true); };
    for (const kind of ['start','end']) $(kind).onclick = () => { region.command(kind); showTab(false, true); };
    $('selection').onpointerdown = event => event.preventDefault();
    $('selection').onclick = () => { region.command('selection'); showTab(false, true); };
    $('save').onclick = () => {
      const name = $('series').value.trim(), prompt = $('prompt').value;
      if (!name) { notice('Nhập tên bộ để lưu prompt.', true); return; }
      const requestId = String(++request); pendingSaves.set(requestId, { name, prompt }); transport.send({ type: 'promptSave', requestId, name, prompt });
    };
    function renderPrompts() { $('saved').replaceChildren(new Option('Chọn prompt', '')); for (const name of Object.keys(prompts)) $('saved').add(new Option(name, name)); }
    $('saved').onchange = () => { const name = $('saved').value; if (Object.hasOwn(prompts, name)) { $('series').value = name; $('prompt').value = prompts[name]; } };
    $('model').onchange = controls;
    function reload() { connected = false; modelsReady = false; checking = true; connectionError = false; controls(); notice('Đang kiểm tra kết nối…'); send('status'); send('models'); }
    $('reload').onclick = reload;
    $('translate').onclick = event => {
      if ((production && !event.isTrusted) || busy) return;
      if (!region.state().valid) { regionState.valid = false; controls(); notice('Vùng cũ không hợp lệ. Hãy nhận diện lại.', true); return; }
      if (!regionState.text.trim() || regionState.text.length > 30000 || !$('prompt').value.trim()) { notice('Cần nội dung tối đa 30.000 ký tự và prompt không rỗng.', true); return; }
      canceled = false; firstDelta = true; busy = true; controls(); notice('Đang dịch… Bạn có thể bấm Hủy.');
      translationId = String(++request);
      transport.send({ type: 'translate', requestId: translationId, input: { text: regionState.text, instructions: $('prompt').value, model: $('model').value } });
    };
    $('cancel').onclick = () => { canceled = true; send('cancel'); controls(); notice('Đã hủy. Giữ bản nháp; bản dịch chưa hoàn tất.', true); };
    function copyText(id, name) {
      return async () => {
        try { await navigator.clipboard.writeText($(id).value); notice(`Đã sao chép ${name}.`); }
        catch { $(id).focus(); $(id).select(); notice('Hãy dùng Ctrl/Cmd+C để sao chép phần đã chọn.', true); }
      };
    }
    $('copy-source').onclick = copyText('source', 'bản gốc');
    $('copy').onclick = copyText('output', 'bản dịch');
    function showTab(settings, focus = false) {
      for (const [id, active] of [['translation-tab', !settings], ['settings-tab', settings]]) {
        $(id).setAttribute('aria-selected', String(active)); $(id).tabIndex = active ? 0 : -1;
        if (active && focus) $(id).focus();
      }
      $('translation-view').hidden = settings; $('settings-view').hidden = !settings;
      $('translation-result').hidden = settings;
    }
    for (const id of ['settings-tab', 'edit-region']) $(id).onpointerdown = event => event.preventDefault();
    $('translation-tab').onclick = () => showTab(false);
    $('settings-tab').onclick = () => showTab(true);
    $('edit-region').onclick = () => showTab(true, true);
    for (const id of ['translation-tab', 'settings-tab']) $(id).onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault(); showTab(event.key === 'End' || (event.key !== 'Home' && id === 'translation-tab'), true);
    };
    $('collapse').onclick = () => { const main = panel.querySelector('main'); main.hidden = !main.hidden; panel.classList.toggle('is-collapsed', main.hidden); $('collapse').textContent = main.hidden ? '+' : '−'; $('collapse').setAttribute('aria-expanded', String(!main.hidden)); $('collapse').setAttribute('aria-label', main.hidden ? 'Mở rộng' : 'Thu gọn'); if (production) send('layout', { collapsed: main.hidden }); };
    function close() { if (closed) return; closed = true; send('cancel'); transport.close(); clearInterval(heartbeat); region.close(); window.removeEventListener('pagehide', close); host.remove(); globalThis.__inkportClose = null; }
    $('close').onclick = close; window.addEventListener('pagehide', close);
    transport.onMessage(event => {
      if (closed) return;
      const active = !event.requestId || event.requestId === translationId;
      if (event.type === 'status') { connected = Boolean(event.enabled && !event.expired); if (!connected) { connectionError = true; if (!busy) notice(event.expired ? 'Phiên đã hết hạn. Mở backend và kết nối lại ChatGPT. Bản nháp được giữ.' : 'Chưa được phép dịch. Mở backend, đăng nhập ChatGPT rồi Kết nối lại.', true); } controls(); readyNotice(); }
      if (event.type === 'models') { const old = $('model').value; $('model').replaceChildren(new Option('Chọn model', '')); for (const model of event.models || []) $('model').add(new Option(model.name, model.slug)); if (event.models?.length) { $('model').value = event.models.some(model => model.slug === old) ? old : event.models[0].slug; } modelsReady = true; if (!event.models?.length) { connectionError = true; if (!busy) notice('Chưa có model. Kiểm tra backend rồi Kết nối lại.', true); } controls(); readyNotice(); }
      if (event.type === 'prompts') { prompts = event.prompts || {}; renderPrompts(); }
      if (event.type === 'saved') { const saved = pendingSaves.get(event.requestId); if (saved) { pendingSaves.delete(event.requestId); prompts = { ...prompts, [saved.name]: saved.prompt }; renderPrompts(); if (!busy) notice('Đã lưu prompt theo tên bộ.'); } }
      if (event.type === 'delta' && busy && !canceled && active) { if (firstDelta) { $('output').value = ''; firstDelta = false; } $('output').value += event.text; }
      if (event.type === 'done' && busy && active) { busy = false; controls(); notice(canceled ? 'Đã hủy. Giữ bản nháp; bản dịch chưa hoàn tất.' : 'Đã nhận bản dịch hoàn chỉnh. Có thể sửa và sao chép.', canceled); }
      if (event.type === 'error') {
        if (event.operation === 'promptSave') pendingSaves.delete(event.requestId);
        const translationError = event.operation === 'translate' || (!event.operation && active);
        if (translationError && active) { busy = false; controls(); }
        if (event.operation === 'status' || event.operation === 'models') connectionError = true;
        if (!busy || (translationError && active)) notice((event.message || 'Lỗi kết nối.') + ' Bản nháp được giữ. Kiểm tra backend, ghép nối, phiên hoặc hạn mức rồi thử lại thủ công.', true);
      }
    });
    const heartbeat = setInterval(() => send('heartbeat'), 20000);
    globalThis.__inkportClose = close; region.command('detect'); send('promptsGet'); reload();
    return { close, host };
  };
})();
