(() => {
  if (globalThis.InkportPanel) return;
  globalThis.InkportPanel = function mount(transport, { region = globalThis.InkportRegion?.(), production = false } = {}) {
    const host = document.createElement('div'); host.dataset.inkport = 'panel';
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;right:16px;top:16px;';
    document.documentElement.append(host); const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style'); style.textContent = `
      :host{color-scheme:light}*{box-sizing:border-box}.panel{font:14px/1.5 system-ui;color:#172125;background:#fffdf8;border:1px solid #8a9690;border-radius:14px;box-shadow:0 8px 36px #0004;width:min(430px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto}header{display:flex;align-items:center;gap:8px;padding:12px 16px;background:#e9f1e8;position:sticky;top:0;z-index:1}strong{flex:1}main{padding:14px}button,input,select,textarea{font:inherit}button{background:#eaf0e8;color:#163e2e;border:1px solid #b1bdb2;border-radius:6px;padding:6px 9px;cursor:pointer}button:disabled{opacity:.45;cursor:default}button.primary{background:#20634c;color:white}label{display:block;margin-top:10px}textarea{display:block;width:100%;resize:vertical;min-height:95px;padding:8px;border:1px solid #aeb8b3;border-radius:6px;background:white;color:#172125}input,select{max-width:100%;padding:5px;border:1px solid #aeb8b3;border-radius:5px;background:white;color:#172125}.row{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}.note{font-size:12px;color:#53615b}#notice{white-space:pre-wrap;margin:10px 0;padding:8px;background:#eff3ed}#notice.error{background:#ffebdf;color:#85301e}[hidden]{display:none!important}#output{min-height:160px}#series{width:160px}
    `; shadow.append(style);
    const panel = document.createElement('section'); panel.className = 'panel'; panel.setAttribute('aria-label', 'Inkport'); panel.setAttribute('role', 'dialog');
    panel.innerHTML = `<header><strong>Inkport · Dịch chương</strong><button id="collapse" aria-label="Thu gọn">−</button><button id="close" aria-label="Đóng">×</button></header><main><div class="note">Kiểm tra vùng gốc trước khi bấm Dịch. Dùng hạn mức ChatGPT qua backend.</div><div class="row"><button id="detect">Nhận diện lại</button><button id="selection">Lấy vùng bôi đen</button></div><div class="row"><button id="start">Chọn mốc đầu</button><button id="end">Chọn mốc cuối</button></div><p id="region" class="note"></p><label>Gốc đã chọn<textarea id="source" readonly></textarea></label><label>Tên bộ / prompt đã lưu<div class="row"><input id="series" placeholder="Tên bộ" maxlength="120"><select id="saved" aria-label="Prompt đã lưu"><option value="">Chọn prompt</option></select><button id="save">Lưu prompt</button></div></label><label>Hướng dẫn dịch<textarea id="prompt" maxlength="8000">Dịch sang tiếng Việt tự nhiên, giữ đầy đủ nội dung, tên riêng và cách xưng hô nhất quán. Chỉ trả về bản dịch.</textarea></label><label>Model <select id="model"><option value="">Đang tải…</option></select></label><div class="row"><button id="translate" class="primary" disabled>Dịch</button><button id="cancel" disabled>Hủy</button><button id="reload">Kết nối lại</button></div><div id="notice" role="status" aria-live="polite"></div><label>Bản dịch (có thể sửa)<textarea id="output"></textarea></label><div class="row"><button id="copy">Sao chép</button></div></main>`;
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
    $('detect').onclick = () => region.command('detect');
    for (const kind of ['start','end']) $(kind).onclick = () => region.command(kind);
    $('selection').onpointerdown = event => event.preventDefault();
    $('selection').onclick = () => region.command('selection');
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
    $('copy').onclick = async () => { try { await navigator.clipboard.writeText($('output').value); notice('Đã sao chép bản dịch.'); } catch { $('output').select(); notice('Hãy dùng Ctrl/Cmd+C để sao chép phần đã chọn.', true); } };
    $('collapse').onclick = () => { const main = panel.querySelector('main'); main.hidden = !main.hidden; $('collapse').textContent = main.hidden ? '+' : '−'; if (production) send('layout', { collapsed: main.hidden }); };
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
