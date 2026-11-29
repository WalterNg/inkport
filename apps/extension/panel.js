(() => {
  if (globalThis.InkportPanel) return;
  const assetBase = globalThis.chrome?.runtime?.getURL?.('assets/') || new URL('assets/', document.currentScript?.src || document.baseURI).href;
  globalThis.InkportPanel = function mount(transport, { region = globalThis.InkportRegion?.(), production = false } = {}) {
    const host = document.createElement('div'); host.dataset.inkport = 'panel';
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;right:16px;top:16px;';
    document.documentElement.append(host); const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style'); style.textContent = `
      :host{color-scheme:light}*{box-sizing:border-box}
      .panel{font:14px/1.5 'Be Vietnam Pro',sans-serif;color:#172125;background:#F8F5EC;border:1px solid #8a9690;border-radius:16px;box-shadow:0 8px 36px #0004;width:min(448px,calc(100vw - 32px));max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);overflow:auto}
      .panel.is-collapsed{max-height:calc(100vh - 16px);max-height:calc(100dvh - 16px);overflow:visible}
      header{display:flex;align-items:center;gap:10px;padding:10px 12px;background:#F8F5EC;position:sticky;top:0;z-index:1;border-radius:15px 15px 0 0}
      .brand-icon{display:block;flex:none;width:44px;height:44px;object-fit:contain}
      .brand{flex:1;min-width:0}.brand-wordmark{display:inline-flex;align-items:center;gap:9px;white-space:nowrap;color:#214B3C;font:400 44px/1.1 'Zhi Mang Xing',cursive;letter-spacing:-1px}
      .brand-seal{display:inline-grid;place-items:center;flex:none;width:23px;height:27px;border-radius:4px 3px 5px 3px;background:#A43E35;color:#F8F5EC;font:400 23px/1 'Zhi Mang Xing',cursive;letter-spacing:0;transform:rotate(-5deg)}
      main{padding:14px}button,input,select,textarea{font:inherit}button{display:inline-flex;align-items:center;justify-content:center;gap:6px;background:#eaf0e8;color:#163e2e;border:1px solid #b1bdb2;border-radius:8px;padding:8px 10px;cursor:pointer;line-height:1.3}
      button:hover:not(:disabled){background:#e9f1e8;border-color:#214B3C}button:disabled{opacity:.45;cursor:default}button.primary{background:#214B3C;color:white;border-color:#214B3C}button.primary:hover:not(:disabled){background:#163e2e}
      button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid #214B3C;outline-offset:2px}
      .icon{width:18px;height:18px;flex:none}.window-button{width:22px;height:26px;padding:0;flex:none;font-size:18px;border:0;background:transparent;border-radius:5px}.window-button:hover:not(:disabled){background:#214B3C0c}#close{color:#A43E35}#close:hover{background:#A43E3512}
      .reconnect-button{width:32px;height:32px;padding:6px;flex:none}
      .tabs{display:flex;gap:4px;background:#eff3ed;padding:4px;border-radius:10px;margin-bottom:10px}.tabs button{flex:1;border-color:transparent;background:transparent;padding:9px}.tabs button[aria-selected="true"]{background:#214B3C;color:white}
      .intro{display:flex;align-items:center;gap:7px;margin:0 0 14px}.intro .icon{width:16px;height:16px}
      header{flex-wrap:nowrap;gap:8px}
      header .brand-icon{width:36px;height:36px}header .brand-wordmark{font-size:34px;gap:4px}header .brand-seal{width:18px;height:22px;font-size:18px}
      .mode-switch{position:relative;display:flex;gap:2px;padding:3px;border:1px solid #c6d3c8;border-radius:10px;background:#eaf0e8;flex:none}
      .mode-switch button{position:relative;width:30px;height:30px;padding:5px;border:0;border-radius:7px;background:transparent;color:#536c5e}
      .mode-switch button[aria-pressed="true"]{background:#214B3C;color:#fff;box-shadow:0 1px 3px #17212520}
      .mode-switch button[aria-pressed="true"]:hover{background:#163e2e}
      .mode-switch button[aria-disabled="true"]{cursor:default}
      .mode-switch button[aria-disabled="true"]>.icon{opacity:.35}
      .mode-tooltip{position:absolute;top:calc(100% + 9px);left:50%;transform:translateX(-50%) translateY(-3px);z-index:5;padding:7px 10px;border-radius:7px;background:#214B3C;color:#fff;font:500 11px/1.4 'Be Vietnam Pro',sans-serif;white-space:nowrap;box-shadow:0 3px 10px #17212525;pointer-events:none;opacity:0;visibility:hidden;transition:opacity .12s,transform .12s}
      .mode-tooltip:before{content:"";position:absolute;bottom:100%;left:50%;margin-left:-4px;border:4px solid transparent;border-bottom-color:#214B3C}
      .mode-switch button:hover .mode-tooltip,.mode-switch button:focus-visible .mode-tooltip{opacity:1;visibility:visible;transform:translateX(-50%) translateY(0)}
      .mode-switch button:has(.mode-tooltip.is-warning){position:static}
      .mode-tooltip.is-warning{left:auto;right:0;width:min(260px,calc(100vw - 48px));white-space:normal;background:#fff6cf;color:#946200;border:1px solid #efcd67;transform:translateY(-3px)}
      .mode-tooltip.is-warning:before{left:auto;right:78px;margin-left:0;border-bottom-color:#efcd67}
      .mode-switch button:hover .mode-tooltip.is-warning,.mode-switch button:focus-visible .mode-tooltip.is-warning{transform:translateY(0)}
      #mode-overlay-tooltip.is-warning:before{right:46px}
      #mode-comic-tooltip.is-warning:before{right:14px}
      .quick-controls{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex:none;min-width:0}
      #reading-mode{height:34px;margin:0;flex:1;min-width:0;width:auto;padding:6px 8px;border-color:#b1c5b5;background:#eff3ed;color:#214B3C;font-size:12px;font-weight:600;cursor:pointer}
      #quick-translate{flex:none;padding:7px 12px;font-size:12px}
      .panel.is-collapsed header{flex-wrap:nowrap;gap:6px;padding:10px;border-radius:15px}
      .panel.is-overlay .brand-wordmark,.panel.is-collapsed .brand-wordmark{font-size:28px;gap:3px}.panel.is-overlay .brand-seal,.panel.is-collapsed .brand-seal{width:15px;height:18px;font-size:15px}.panel.is-collapsed .brand-icon{width:30px;height:30px}
      .panel.is-collapsed .quick-controls{order:0;flex:1;gap:6px}
      #compact-status{margin:0;padding:0 12px 8px;font-size:11px;line-height:1.5;color:#53615b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #compact-status.warning{color:#946200}#compact-status.error{color:#85301e}#compact-status:empty{display:none}
      #overlay-controls{display:flex;align-items:center;gap:14px;margin:0 0 14px;padding:12px 0;border-bottom:1px solid #d2ded3}#overlay-original{flex:none;padding:8px 10px;font-size:12px}.opacity-control{flex:1;min-width:0}.opacity-label{display:flex;justify-content:space-between;align-items:center;gap:8px}.opacity-label output{font-size:12px;font-weight:600;color:#214B3C;font-variant-numeric:tabular-nums}
      #overlay-opacity{height:6px;padding:0;border:0;margin:10px 0 3px;accent-color:#214B3C;background:transparent;cursor:pointer}
      .card{padding:14px;border:1px solid #dce2dc;border-radius:12px;box-shadow:0 2px 5px #17212508;margin:0 0 12px;background:#F8F5EC}
      .card-heading{display:flex;align-items:center;gap:8px;margin-bottom:12px}.card-heading>.icon{color:#214B3C;width:21px;height:21px}.card-heading h2{font-size:16px;line-height:1.4;margin:0;flex:1;min-width:0;letter-spacing:-.2px}.card-heading .muted{font-size:13px;font-weight:400;color:#53615b}
      label{display:block;font-size:12px;color:#53615b}.config-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:start;margin-bottom:12px}.config-grid label{min-width:0}
      input,select{display:block;width:100%;min-width:0;padding:8px;border:1px solid #aeb8b3;border-radius:7px;background:white;color:#172125;margin-top:4px;font-size:12px;height:35px}
      select{appearance:none;-webkit-appearance:none;padding-right:32px;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%2353615b' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m4 6 4 4 4-4'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 10px center;background-size:16px}
      .config-grid{margin-bottom:8px}.config-grid .model-field{grid-column:auto}
      .more-prompts{display:flex;align-items:center;justify-content:flex-end;gap:5px;color:#214B3C;font-size:12px;text-underline-offset:3px;margin-top:8px}.more-prompts .icon{width:16px;height:16px}.more-prompts:focus-visible{outline:2px solid #214B3C;outline-offset:3px}
      #prompt-picker{position:relative;min-width:0}#prompt-tooltip{position:absolute;left:0;top:100%;margin-top:0;z-index:4;width:350px;max-width:calc(100vw - 90px);padding:12px;border:1px solid #b1bdb2;border-radius:8px;background:#F8F5EC;box-shadow:0 4px 18px #17212522;color:#172125;font-size:12px;overflow-wrap:anywhere}
      #prompt-tooltip strong{display:block}#prompt-tooltip-body{white-space:pre-wrap;margin:6px 0 0;max-height:220px;overflow:auto}
      .text-section{margin:18px 0 0}.text-section .card-heading{margin-bottom:8px}.text-editor{position:relative}.text-editor textarea{padding-right:46px}.text-editor .copy-button{position:absolute;right:18px;top:8px;width:29px;height:29px;padding:6px;background:#eaf0e8;opacity:0;pointer-events:none;transition:opacity .12s}
      .text-editor:hover .copy-button,.text-editor:focus-within .copy-button{opacity:1;pointer-events:auto}.copy-button:focus-visible{opacity:1;pointer-events:auto}
      @media(hover:none){.text-editor .copy-button{opacity:1;pointer-events:auto}}
      .template-field{margin:12px 0 6px}.template-actions{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}#template-body{font-size:13px;min-height:155px}
      textarea{display:block;width:100%;resize:vertical;min-height:94px;padding:10px;border:1px solid #aeb8b3;border-radius:8px;background:white;color:#172125;line-height:1.6}
      #source{min-height:130px}#output{min-height:170px}.copy-button{font-size:11px;padding:5px 7px;flex:none}.copy-button .icon{width:14px;height:14px}
      .source-footer{display:flex;align-items:center;gap:8px;margin-top:8px}.source-footer .note{flex:1;margin:0}
      .row{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}.note{font-size:11px;color:#53615b}.settings-help{margin:0 0 12px}
      .notice{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;margin:14px 0 10px;padding:9px 11px;border:1px solid #dce2dc;border-radius:8px;background:#eff3ed;color:#163e2e}.notice:empty{display:none}.notice.error{background:#ffebdf;color:#85301e;border-color:#e5c4b5}
      .notice.warning{background:#fff4cf;color:#946200;border-color:#e8ce79}
      .actions{margin:0;gap:8px}.actions button{padding:9px 12px}.actions .primary{min-width:90px}
      #translation-progress-wrap{margin:12px 0 0}#translation-progress{display:block;width:100%;height:7px;border:0;border-radius:8px;overflow:hidden;accent-color:#214B3C;background:#eaf0e8}
      #translation-progress::-webkit-progress-bar{background:#eaf0e8;border-radius:8px}#translation-progress::-webkit-progress-value{background:#214B3C;border-radius:8px}#translation-progress::-moz-progress-bar{background:#214B3C}
      #translation-progress-label{margin:5px 0 0;font-size:11px;color:#53615b}.output-footer{margin:8px 0 0}
      .divider{display:flex;align-items:center;gap:10px;margin:16px 8px;color:#214B3C}.divider:before,.divider:after{content:"";height:1px;background:#dce2dc;flex:1}.divider span{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:#eff3ed}
      [hidden]{display:none!important}
      @media(max-width:380px){header,.panel.is-collapsed header{flex-wrap:wrap}.quick-controls,.panel.is-collapsed .quick-controls{order:2;flex-basis:100%}.tabs button{font-size:12px;white-space:nowrap}main{padding:10px}.card{padding:11px}.brand-wordmark{font-size:36px;gap:6px}.brand-seal{width:20px;height:23px;font-size:20px}.brand-icon{width:38px;height:38px}.config-grid{grid-template-columns:1fr 1fr}.config-grid .model-field{grid-column:auto}.actions{gap:6px}.actions button{padding:8px}.source-footer{align-items:flex-start}}
    `; shadow.append(style);
    const panel = document.createElement('section'); panel.className = 'panel'; panel.setAttribute('aria-label', 'Inkport'); panel.setAttribute('role', 'dialog');
    const paths = {
      translate: '<path d="M3 5h12M9 2v3M5 5c1 6 4 9 9 12M13 5c-1 6-4 9-10 12M14 21l4-11 4 11M16 17h4"/>',
      settings: '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831 2.34 2.34 0 0 1 2.33-4.033 2.34 2.34 0 0 0 3.32-1.915Z"/><circle cx="12" cy="12" r="3"/>',
      layers: '<path d="m12 3 10 6-10 6L2 9l10-6ZM2 13l10 6 10-6M2 17l10 6 10-6"/>',
      edit: '<path d="m15 4 5 5M3 21l5-1L21 7a2 2 0 0 0-5-5L3 15v6ZM3 21h18"/>',
      file: '<path d="M14 2H5v20h14V7l-5-5ZM14 2v6h5M8 12h8M8 16h8"/>',
      copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
      play: '<path d="m6 3 15 9-15 9V3Z"/>',
      cancel: '<path d="m6 6 12 12M6 18 18 6"/>',
      refresh: '<path d="M3 12a9 9 0 0 1 15.36-6.36L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.36 6.36L3 16M3 21v-5h5"/>',
      arrowRight: '<path d="M4 12h16M13 5l7 7-7 7"/>',
      down: '<path d="M12 3v18M4 13l8 8 8-8"/>',
      comic: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18M3 12h9M12 10h9"/>',
      info: '<circle cx="12" cy="12" r="10"/><path d="M12 11v6M12 7v1"/>',
    };
    const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
    panel.innerHTML = `
      <header>
        <img class="brand-icon" src="${assetBase}icons/icon-128.png" width="44" height="44" alt="">
        <div class="brand"><span class="brand-wordmark" aria-label="InkPort">InkPort<span class="brand-seal" aria-hidden="true">墨</span></span></div>
        <div class="quick-controls">
          <button id="quick-translate" class="primary" hidden disabled>Dịch</button>
          <select id="reading-mode" aria-label="Chế độ" hidden><option value="text" selected>Dịch thành văn bản</option><option value="overlay">Dịch trực tiếp</option><option value="comic">Dịch truyện tranh</option></select>
          <div class="mode-switch" role="group" aria-label="Chế độ dịch">
            <button id="mode-text" type="button" aria-label="Dịch văn bản" aria-describedby="mode-text-tooltip" aria-pressed="true">${icon('file')}<span id="mode-text-tooltip" class="mode-tooltip" role="tooltip">Dịch văn bản</span></button>
            <button id="mode-overlay" type="button" aria-label="Dịch trực tiếp" aria-describedby="mode-overlay-tooltip" aria-pressed="false">${icon('layers')}<span id="mode-overlay-tooltip" class="mode-tooltip" role="tooltip">Dịch trực tiếp</span></button>
            <button id="mode-comic" type="button" aria-label="Dịch truyện tranh" aria-describedby="mode-comic-tooltip" aria-pressed="false">${icon('comic')}<span id="mode-comic-tooltip" class="mode-tooltip" role="tooltip">Dịch truyện tranh</span></button>
          </div>
        </div>
        <button id="collapse" class="window-button" aria-label="Thu gọn" aria-expanded="true">−</button>
        <button id="close" class="window-button" aria-label="Đóng">×</button>
      </header>
      <p id="compact-status" role="status" aria-live="polite" hidden></p>
      <main>
        <section id="reading-mode-section" aria-label="Tùy chọn dịch trực tiếp">
          <div id="overlay-controls" hidden>
            <button id="overlay-original" aria-pressed="false">Xem bản gốc</button>
            <div class="opacity-control">
              <div class="opacity-label"><label for="overlay-opacity">Độ che nền</label><output id="overlay-opacity-value" for="overlay-opacity">94%</output></div>
              <input id="overlay-opacity" type="range" min="20" max="100" value="94">
            </div>
          </div>
        </section>
        <div class="tabs" role="tablist" aria-label="Chức năng Inkport">
          <button id="translation-tab" role="tab" aria-controls="translation-view" aria-selected="true">${icon('translate')} Dịch chương</button>
          <button id="settings-tab" role="tab" aria-controls="settings-view" aria-selected="false" tabindex="-1">${icon('settings')} Cài đặt</button>
        </div>
        <p class="note intro">${icon('info')}<span>Dùng hạn mức ChatGPT qua backend.</span></p>
        <section id="translation-view" role="tabpanel" aria-labelledby="translation-tab">
          <section class="card" aria-labelledby="config-heading">
            <div class="card-heading">${icon('layers')}<h2 id="config-heading">Cấu hình dịch</h2><button id="reload" class="reconnect-button" aria-label="Kết nối lại" title="Kết nối lại">${icon('refresh')}</button></div>
            <div class="config-grid">
              <div id="prompt-picker">
                <label for="saved">Chọn prompt</label><select id="saved" aria-describedby="prompt-tooltip"><option value="">Dịch tiếng Việt</option></select>
                <div id="prompt-tooltip" role="tooltip" hidden><strong id="prompt-tooltip-name"></strong><p id="prompt-tooltip-body" tabindex="0" aria-label="Nội dung prompt đang chọn"></p></div>
              </div>
              <label for="model" class="model-field">Model<select id="model"><option value="">Đang tải…</option></select></label>
            </div>
            <a id="more-prompts" class="more-prompts" href="#settings-view"><span>Xem thêm prompt</span>${icon('arrowRight')}</a>
          </section>
          <section id="source-section" class="text-section" aria-labelledby="source-heading">
            <div class="card-heading">${icon('file')}<h2 id="source-heading"><label for="source" style="font:inherit;color:inherit">Bản gốc đã chọn</label></h2></div>
            <div class="text-editor"><textarea id="source" readonly aria-describedby="region"></textarea><button id="copy-source" class="copy-button" aria-label="Sao chép bản gốc" title="Sao chép bản gốc">${icon('copy')}</button></div>
            <div class="source-footer"><p id="region" class="note"></p></div>
          </section>
        </section>
        <section id="settings-view" role="tabpanel" aria-labelledby="settings-tab" hidden>
          <section aria-labelledby="templates-heading">
            <div class="card-heading">${icon('edit')}<h2 id="templates-heading">Prompt của bạn</h2></div>
            <p class="note settings-help">Chọn prompt để xem và chỉnh sửa, hoặc tạo prompt mới để dùng trên trang Dịch.</p>
            <label for="template-list">Chọn prompt<select id="template-list"><option value="">Tạo mẫu mới</option></select></label>
            <label for="template-name" class="template-field">Tên prompt</label><input id="template-name" placeholder="Ví dụ: Dịch truyện cổ trang" maxlength="120">
            <label for="template-body" class="template-field">Nội dung prompt</label><textarea id="template-body" maxlength="8000" placeholder="Nhập hướng dẫn dịch cho mẫu này…"></textarea>
            <div id="template-notice" class="notice" role="status" aria-live="polite"></div>
            <button id="prompts-retry" hidden>Tải lại kho prompt</button>
            <div class="template-actions"><button id="template-create" class="primary">Tạo prompt mẫu</button></div>
          </section>
        </section>
        <div id="translation-controls">
        <div id="notice" class="notice" role="status" aria-live="polite"></div>
        <div id="actions" class="row actions"><button id="translate" class="primary" disabled>${icon('play')} Dịch</button><button id="cancel" disabled>${icon('cancel')} Hủy</button></div>
        <div id="translation-progress-wrap" hidden><progress id="translation-progress" max="1" value="0" aria-label="Tiến trình dịch" aria-describedby="translation-progress-label"></progress><p id="translation-progress-label" role="status" aria-live="polite"></p></div>
        </div>
        <div id="translation-result">
          <div class="divider" aria-hidden="true"><span>${icon('down')}</span></div>
          <section class="text-section" aria-labelledby="output-heading">
            <div class="card-heading">${icon('file')}<h2 id="output-heading"><label for="output" style="font:inherit;color:inherit">Bản dịch <span class="muted">(có thể sửa)</span></label></h2></div>
            <div class="text-editor"><textarea id="output" aria-describedby="output-count" aria-busy="false"></textarea><button id="copy" class="copy-button" aria-label="Sao chép bản dịch" title="Sao chép bản dịch">${icon('copy')}</button></div>
            <p id="output-count" class="note output-footer">0 ký tự</p>
          </section>
        </div>
      </main>`;
    shadow.append(panel); const $ = id => shadow.getElementById(id);
    let regionState = { text: '', count: 0, valid: false }, comicState = { count: 0, valid: false, message: '' }, busy = false, connected = false, modelsReady = false, promptsReady = false, closed = false, canceled = false, userCanceled = false, firstDelta = false, prompts = {}, request = 0, translationId = null, checking = false, connectionError = false;
    const defaultPrompt = { name: 'Dịch tiếng Việt', text: 'Dịch sang tiếng Việt tự nhiên, giữ đầy đủ nội dung, tên riêng và cách xưng hô nhất quán. Chỉ trả về bản dịch dưới dạng văn bản thuần. Không dùng Markdown, không tự thêm định dạng in đậm hoặc in nghiêng. Giữ nguyên định dạng của bản gốc: số đoạn, thứ tự đoạn, vị trí xuống dòng, dòng trống, tiêu đề và ký hiệu phân cảnh. Không tự ý gộp đoạn, tách đoạn, thêm hoặc bỏ dòng trống. Mỗi đoạn gốc phải tương ứng với đúng một đoạn dịch. Chỉ dịch nội dung, không thêm lời dẫn, nhận xét hay bọc bản dịch trong khối mã. Trước khi trả kết quả, đối chiếu lại cấu trúc bản dịch với bản gốc và sửa mọi chỗ lệch.' };
    const defaultComicPrompt = 'Dịch lời thoại truyện tranh sang tiếng Việt tự nhiên, súc tích, đúng khẩu ngữ nhân vật và ngắn gọn để vừa vặn trong bong bóng thoại. Giữ nhất quán tên riêng và cách xưng hô xuyên suốt các khung tranh.';
    prompts = { [defaultPrompt.name]: defaultPrompt.text };
    let overlaySession = null, discardedTranslation = null, activeMode = 'text';
    const pendingSaves = new Map();
    const isDirect = () => $('reading-mode').value === 'overlay' || $('reading-mode').value === 'comic';
    const isComic = () => $('reading-mode').value === 'comic';
    const selectedPrompt = () => overlaySession ? {name: overlaySession.promptName, text: overlaySession.instructions} : Object.hasOwn(prompts, $('saved').value) ? { name: $('saved').value, text: prompts[$('saved').value] } : { name: defaultPrompt.name, text: isComic() ? defaultComicPrompt : prompts[defaultPrompt.name] };
    const send = (type, data = {}) => { const requestId = String(++request); transport.send({ type, requestId, ...data }); return requestId; };
    let regionError = null;
    function notice(text, error = false, target = 'notice') { if (target === 'notice') regionError = null; const severity = error === 'warning' ? 'warning' : error ? 'error' : ''; $(target).textContent = text; $(target).className = severity ? 'notice ' + severity : 'notice'; if (target === 'notice') { $('compact-status').textContent = text; $('compact-status').className = severity; } }
    function outputCount() { $('output-count').textContent = `${Array.from($('output').value).length} ký tự`; }
    $('output').oninput = () => { outputCount(); controls(); };
    let progressStatus = 'idle';
    function progress(status) {
      if (status === progressStatus) return;
      progressStatus = status;
      $('translation-progress-wrap').hidden = false;
      const running = status === 'waiting' || status === 'streaming';
      if (running) $('translation-progress').removeAttribute('value');
      else $('translation-progress').value = status === 'completed' ? 1 : 0;
      $('output').setAttribute('aria-busy', String(running));
      $('translation-progress-label').textContent = {
        waiting: 'Đang chuẩn bị dịch…', streaming: 'Đang nhận bản dịch…',
        completed: 'Dịch hoàn tất.', canceled: 'Đã hủy · Bản dịch chưa hoàn tất.', error: 'Dịch bị gián đoạn · Giữ bản nháp.'
      }[status];
    }
    function controls() {
      const direct = isDirect(), comic = isComic();
      const label = busy ? (canceled ? (direct ? 'Đang dừng…' : 'Đang hủy…') : (direct ? 'Tạm dừng' : 'Hủy')) : overlaySession?.completed ? 'Đã dịch xong' : overlaySession ? 'Dịch tiếp' : 'Dịch';
      const sourceValid = comic ? comicState.valid : regionState.valid;
      $('template-create').disabled = !promptsReady || pendingSaves.size > 0;
      $('translate').disabled = busy || Boolean(direct && overlaySession?.completed) || !connected || !promptsReady || !sourceValid || !$('model').value;
      $('translate').innerHTML = icon('play') + ' ' + (direct ? label : 'Dịch');
      $('cancel').disabled = !busy || canceled;
      $('cancel').innerHTML = icon('cancel') + ' ' + (direct ? (canceled ? 'Đang dừng…' : 'Tạm dừng') : 'Hủy');
      $('quick-translate').disabled = busy ? canceled : $('translate').disabled;
      $('quick-translate').innerHTML = icon(busy ? 'cancel' : 'play') + '<span>' + label + '</span>';
      for (const id of ['mode-text','mode-overlay','mode-comic','reload','reading-mode']) $(id).disabled = busy;
      for (const id of ['saved','model']) $(id).disabled = busy || Boolean(overlaySession);
      const hasResult = Boolean(overlaySession || progressStatus !== 'idle' || $('output').value);
      for (const [mode, modeLabel] of [['text', 'Dịch văn bản'], ['overlay', 'Dịch trực tiếp'], ['comic', 'Dịch truyện tranh']]) {
        const tooltip = $('mode-' + mode + '-tooltip');
        const willDiscard = hasResult && $('reading-mode').value !== mode;
        tooltip.classList.toggle('is-warning', willDiscard);
        tooltip.textContent = willDiscard ? modeLabel + ' · Đổi chế độ sẽ xóa tiến trình và bản dịch hiện tại.' : modeLabel;
      }
    }
    function paragraphProgress() {
      if (!overlaySession) return;
      $('translation-progress-wrap').hidden = false;
      $('translation-progress').value = overlaySession.total ? overlaySession.count / overlaySession.total : 0;
      $('translation-progress-label').textContent = overlaySession.comic
        ? `Đã dịch ${overlaySession.count}/${overlaySession.total} trang truyện.`
        : `Đã nhận ${overlaySession.count}/${overlaySession.total} đoạn hoàn chỉnh.`;
      $('compact-status').textContent = $('translation-progress-label').textContent;
    }
    function discardOverlaySession() {
      overlaySession = null; progressStatus = 'idle';
      $('translation-progress-wrap').hidden = true; $('translation-progress').value = 0; $('translation-progress-label').textContent = '';
      $('output').setAttribute('aria-busy', 'false'); notice(''); updateTooltip();
    }
    function readyNotice() { if (checking && connected && modelsReady && !connectionError && !busy) { checking = false; notice(''); } }
    function regionEvent(event) {
      const comicMode = isComic() || Boolean(overlaySession?.comic);
      const discarded = !comicMode && overlaySession && (!event.valid || event.revision !== regionState.revision || event.text !== regionState.text);
      if (discarded) { if (busy) discardedTranslation = translationId; discardOverlaySession(); if (busy) { canceled = true; send('cancel'); } }
      regionState = event; $('source').value = event.text || ''; $('region').textContent = `${(event.text || '').length} ký tự`;
      if (!comicMode && busy && !event.valid) { canceled = true; if (!discarded) progress('canceled'); send('cancel'); }
      controls();
      if (comicMode) return;
      if (event.error && event.message) { notice(event.message, true); regionError = event.message; }
      else if (event.valid && regionError && $('notice').textContent === regionError) notice(event.message || '');
    }
    region.onChange(regionEvent);
    function templateButton() { $('template-create').textContent = Object.hasOwn(prompts, $('template-name').value.trim()) ? 'Cập nhật prompt mẫu' : 'Tạo prompt mẫu'; }
    $('prompts-retry').onclick = () => { $('prompts-retry').hidden = true; notice('Đang tải kho prompt…', false, 'template-notice'); send('promptsGet'); };
    $('template-name').oninput = templateButton;
    $('template-create').onclick = () => {
      if (!promptsReady || pendingSaves.size) return;
      const name = $('template-name').value.trim(), prompt = $('template-body').value;
      if (!name || name.length > 120 || !prompt.trim() || prompt.length > 8000) { notice('Nhập tên prompt (tối đa 120 ký tự) và nội dung (tối đa 8.000 ký tự).', true, 'template-notice'); return; }
      notice('Đang lưu prompt…', false, 'template-notice');
      const requestId = String(++request); pendingSaves.set(requestId, { name, prompt }); $('template-create').disabled = true;
      transport.send({ type: 'promptSave', requestId, name, prompt });
    };
    function updateTooltip() { const prompt = selectedPrompt(); $('prompt-tooltip-name').textContent = prompt.name; $('prompt-tooltip-body').textContent = prompt.text; }
    function renderPrompts() {
      const selected = overlaySession ? overlaySession.promptValue : $('saved').value, editing = $('template-list').value;
      $('saved').replaceChildren(new Option(defaultPrompt.name, '')); $('template-list').replaceChildren(new Option('Tạo mẫu mới', ''));
      for (const name of Object.keys(prompts)) { if (name !== defaultPrompt.name) $('saved').add(new Option(name, name)); $('template-list').add(new Option(name, name)); }
      if (overlaySession && selected && !Object.hasOwn(prompts, selected)) $('saved').add(new Option(overlaySession.promptName, selected));
      $('saved').value = overlaySession ? selected : selected !== defaultPrompt.name && Object.hasOwn(prompts, selected) ? selected : '';
      $('template-list').value = Object.hasOwn(prompts, editing) ? editing : '';
      updateTooltip(); templateButton();
    }
    $('saved').onchange = updateTooltip;
    $('template-list').onchange = () => {
      notice('', false, 'template-notice');
      const name = $('template-list').value;
      $('template-name').value = name; $('template-body').value = Object.hasOwn(prompts, name) ? prompts[name] : ''; templateButton();
    };
    const showTooltip = () => { updateTooltip(); $('prompt-tooltip').hidden = false; };
    $('prompt-picker').onmouseenter = showTooltip;
    $('prompt-picker').onmouseleave = () => { if (!$('prompt-picker').contains(shadow.activeElement)) $('prompt-tooltip').hidden = true; };
    $('saved').onfocus = showTooltip;
    $('prompt-picker').onfocusout = event => { if (!$('prompt-picker').contains(event.relatedTarget)) $('prompt-tooltip').hidden = true; };
    $('prompt-picker').onkeydown = event => { if (event.key === 'Escape') { $('prompt-tooltip').hidden = true; if (shadow.activeElement === $('prompt-tooltip-body')) $('saved').focus(); $('prompt-tooltip').hidden = true; } };
    renderPrompts();
    $('model').onchange = controls;
    function reload() { connected = false; modelsReady = false; checking = true; connectionError = false; controls(); notice('Đang kiểm tra kết nối…'); send('status'); send('models'); }
    $('reload').onclick = reload;
    let showingOriginal = false;
    function overlaySettings() {
      $('overlay-opacity-value').textContent = $('overlay-opacity').value + '%';
      const event = {type: 'overlaySettings', visible: !showingOriginal, opacity: Number($('overlay-opacity').value) / 100};
      if (production) transport.send(event); else region.overlayEvent?.(event);
      $('overlay-original').setAttribute('aria-pressed', String(showingOriginal));
      $('overlay-original').textContent = showingOriginal ? 'Xem bản dịch' : 'Xem bản gốc';
    }
    $('reading-mode').onchange = () => {
      const mode = $('reading-mode').value;
      const direct = isDirect(), comic = isComic();
      const modeChanged = activeMode !== mode;
      activeMode = mode;
      panel.classList.toggle('is-overlay', direct);
      $('mode-text').setAttribute('aria-pressed', String(mode === 'text'));
      $('mode-overlay').setAttribute('aria-pressed', String(mode === 'overlay'));
      $('mode-comic').setAttribute('aria-pressed', String(comic));
      $('overlay-controls').hidden = !direct;
      $('quick-translate').hidden = !direct;
      showTab(false); setCollapsed(direct);
      if (modeChanged) {
        discardedTranslation = translationId; translationId = null;
        discardOverlaySession(); $('output').value = ''; outputCount();
        canceled = false; userCanceled = false; firstDelta = false; showingOriginal = false;
        $('overlay-original').setAttribute('aria-pressed', 'false'); $('overlay-original').textContent = 'Xem bản gốc';
        if (production) send('overlayClear'); else { region.overlayEvent?.({type:'overlayClear'}); send('overlayClear'); }
      }
      if (comic) {
        notice(comicState.message || 'Đang nhận diện ảnh truyện tranh…', Boolean(comicState.message && !comicState.valid));
        send('comicDetect');
      }
      updateTooltip();
      controls();
    };
    for (const mode of ['text','overlay','comic']) $('mode-' + mode).onclick = () => { if (busy) return; $('reading-mode').value = mode; $('reading-mode').onchange(); };
    $('overlay-opacity').oninput = overlaySettings;
    $('overlay-original').onclick = () => { showingOriginal = !showingOriginal; overlaySettings(); };
    $('translate').onclick = event => {
      if ((production && !event.isTrusted) || busy || !promptsReady) return;
      const mode = $('reading-mode').value;
      const direct = isDirect(), comic = isComic();
      if (comic) {
        if (!comicState.valid) { controls(); return; }
        if (!selectedPrompt().text.trim()) { notice('Cần prompt không rỗng.', true); return; }
      } else {
        if (!region.state().valid) { regionState.valid = false; controls(); return; }
        if (!regionState.text.trim() || regionState.text.length > 30000 || !selectedPrompt().text.trim()) { notice('Cần nội dung tối đa 30.000 ký tự và prompt không rỗng.', true); return; }
      }
      if (direct && overlaySession?.completed) return;
      const resume = direct && Boolean(overlaySession);
      if (direct && !overlaySession) overlaySession = {
        comic,
        promptName: selectedPrompt().name, promptValue: $('saved').value,
        instructions: selectedPrompt().text, model: $('model').value,
        modelName: $('model').selectedOptions[0]?.textContent || $('model').value,
        count: 0, total: comic ? comicState.count : regionState.count, completed: false
      };
      discardedTranslation = null; canceled = false; userCanceled = false; firstDelta = !resume || overlaySession?.count === 0; busy = true; outputCount(); progress('waiting'); controls(); notice(direct ? 'Đang dịch… Bạn có thể bấm Tạm dừng.' : 'Đang dịch… Bạn có thể bấm Hủy.');
      if (direct) paragraphProgress();
      translationId = String(++request);
      if (comic) {
        transport.send({ type: 'translate', requestId: translationId, resume, input: { mode: 'comic', instructions: overlaySession?.instructions || selectedPrompt().text, model: overlaySession?.model || $('model').value } });
        return;
      }
      let paragraphs;
      if (!production) {
        try { if (mode === 'overlay') paragraphs = region.prepareOverlay(translationId, resume); else region.overlayEvent?.({type: 'overlayClear'}); }
        catch (error) { busy = false; if (!resume) discardOverlaySession(); progress('error'); controls(); notice(error.message, true); return; }
      }
      transport.send({ type: 'translate', requestId: translationId, resume, input: { text: regionState.text, instructions: overlaySession?.instructions || selectedPrompt().text, model: overlaySession?.model || $('model').value, ...(mode === 'overlay' ? {mode, ...(paragraphs ? {paragraphs} : {})} : {}) } });
    };
    $('cancel').onclick = () => { if (!busy || canceled) return; userCanceled = true; canceled = true; progress('canceled'); send('cancel'); controls(); notice(overlaySession ? (overlaySession.comic ? 'Đang dừng… Giữ các trang đã dịch.' : 'Đang dừng… Giữ các đoạn hoàn chỉnh.') : 'Đã hủy. Bản nháp được giữ.', 'warning'); if (overlaySession) paragraphProgress(); };
    function copyText(id, name) {
      return async () => {
        try { await navigator.clipboard.writeText($(id).value); notice(`Đã sao chép ${name}.`); }
        catch { $(id).focus(); $(id).select(); notice('Hãy dùng Ctrl/Cmd+C để sao chép phần đã chọn.', true); }
      };
    }
    $('copy-source').onclick = copyText('source', 'bản gốc');
    $('copy').onclick = copyText('output', 'bản dịch');
    function showTab(settings, focus = false) {
      const direct = isDirect();
      $('reading-mode-section').hidden = settings;
      for (const [id, active] of [['translation-tab', !settings], ['settings-tab', settings]]) {
        $(id).setAttribute('aria-selected', String(active)); $(id).tabIndex = active ? 0 : -1;
        if (active && focus) $(id).focus();
      }
      $('translation-view').hidden = settings; $('settings-view').hidden = !settings;
      $('source-section').hidden = settings || direct;
      $('actions').hidden = direct;
      $('translation-result').hidden = settings || direct; $('translation-controls').hidden = settings; $('prompt-tooltip').hidden = true;
      if (settings && !$('template-name').value && !$('template-body').value) {
        $('template-list').value = selectedPrompt().name; $('template-list').onchange();
      }
    }
    $('settings-tab').onpointerdown = event => event.preventDefault();
    $('translation-tab').onclick = () => showTab(false);
    $('settings-tab').onclick = () => showTab(true);
    $('more-prompts').onclick = event => { event.preventDefault(); showTab(true); $('template-name').focus(); };
    for (const id of ['translation-tab', 'settings-tab']) $(id).onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault(); showTab(event.key === 'End' || (event.key !== 'Home' && id === 'translation-tab'), true);
    };
    function setCollapsed(collapsed) { const main = panel.querySelector('main'); main.hidden = collapsed; panel.classList.toggle('is-collapsed', main.hidden); $('collapse').textContent = main.hidden ? '+' : '−'; $('collapse').setAttribute('aria-expanded', String(!main.hidden)); $('collapse').setAttribute('aria-label', main.hidden ? 'Mở rộng' : 'Thu gọn'); $('compact-status').hidden = !main.hidden || !isDirect(); if (production) send('layout', { collapsed: main.hidden }); }
    $('collapse').onclick = () => setCollapsed(!panel.querySelector('main').hidden);
    $('quick-translate').onclick = event => { if (busy) $('cancel').onclick(event); else $('translate').onclick(event); };
    function close() { if (closed) return; closed = true; send('cancel'); transport.close(); clearInterval(heartbeat); region.close(); window.removeEventListener('pagehide', close); host.remove(); globalThis.__inkportClose = null; }
    $('close').onclick = close; window.addEventListener('pagehide', close);
    transport.onMessage(event => {
      if (closed) return;
      if (event.requestId && event.requestId === discardedTranslation) { if (['done','error'].includes(event.type)) { busy = false; controls(); } return; }
      const active = !event.requestId || event.requestId === translationId;
      if (event.operation === 'translate' && !active) return;
      if (event.type === 'comicState') {
        comicState = { count: Number(event.count) || 0, valid: event.valid === true, message: String(event.message || '') };
        if (overlaySession?.comic && comicState.count > overlaySession.total) {
          overlaySession.total = comicState.count;
          if (overlaySession.completed) {
            overlaySession.completed = false;
            if (!busy) notice(`Đã tải thêm trang mới (${overlaySession.count}/${overlaySession.total}). Bấm Dịch tiếp để dịch tiếp.`);
          }
          paragraphProgress();
        }
        controls();
        if (isComic() && !busy && !overlaySession && comicState.message) notice(comicState.message, !comicState.valid);
      }
      if (event.type === 'status') { connected = Boolean(event.enabled && !event.expired); if (!connected) { connectionError = true; if (!busy) notice(event.expired ? 'Phiên đã hết hạn. Mở backend và kết nối lại ChatGPT. Bản nháp được giữ.' : 'Chưa được phép dịch. Mở backend, đăng nhập ChatGPT rồi Kết nối lại.', true); } controls(); readyNotice(); }
      if (event.type === 'models') { const old = overlaySession?.model || $('model').value; $('model').replaceChildren(new Option('Chọn model', '')); for (const model of event.models || []) $('model').add(new Option(model.name, model.slug)); if (event.models?.length) { const preferred = event.models.find(model => [model.slug, model.name].some(value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '') === 'gpt6luna')); $('model').value = event.models.some(model => model.slug === old) ? old : (preferred || event.models[0]).slug; } if (overlaySession) { if (![...$('model').options].some(option => option.value === overlaySession.model)) $('model').add(new Option(overlaySession.modelName, overlaySession.model)); $('model').value = overlaySession.model; } modelsReady = true; if (!event.models?.length) { connectionError = true; if (!busy) notice('Chưa có model. Kiểm tra backend rồi Kết nối lại.', true); } controls(); readyNotice(); }
      if (event.type === 'prompts') {
        promptsReady = true; $('prompts-retry').hidden = true; notice('', false, 'template-notice');
        const editing = $('template-list').value;
        const pristine = editing && $('template-name').value === editing && $('template-body').value === prompts[editing];
        prompts = { [defaultPrompt.name]: defaultPrompt.text, ...event.prompts }; renderPrompts();
        if (pristine && Object.hasOwn(prompts, editing)) $('template-list').onchange();
        controls();
      }
      if (event.type === 'saved') { const saved = pendingSaves.get(event.requestId); if (saved) { pendingSaves.delete(event.requestId); prompts = { ...prompts, [saved.name]: saved.prompt }; renderPrompts(); if (!overlaySession) $('saved').value = saved.name === defaultPrompt.name ? '' : saved.name; if ($('template-name').value.trim() === saved.name && $('template-body').value === saved.prompt) $('template-list').value = saved.name; updateTooltip(); $('template-create').disabled = false; notice('Đã lưu prompt. Có thể chọn trên trang Dịch.', false, 'template-notice'); } }
      if (event.type === 'overlayStart' && busy && active) { if (overlaySession) { overlaySession.count = event.count || 0; overlaySession.total = event.total || event.count; } overlaySettings(); paragraphProgress(); }
      if (event.type === 'comicStart' && busy && active) { if (overlaySession) { overlaySession.count = event.count || 0; overlaySession.total = event.total || event.count; } overlaySettings(); paragraphProgress(); }
      if (event.type === 'comicProgress' && busy && overlaySession && active) {
        overlaySession.count = event.count; overlaySession.total = event.total;
        progress('streaming'); paragraphProgress();
      }
      if (event.type === 'comicWaiting' && busy && overlaySession && active) {
        overlaySession.count = event.count; overlaySession.total = event.total;
        $('translation-progress-wrap').hidden = false;
        $('translation-progress').value = overlaySession.total ? overlaySession.count / overlaySession.total : 0;
        const msg = `Đã dịch ${overlaySession.count}/${overlaySession.total} trang · Tự dịch khi bạn cuộn.`;
        $('translation-progress-label').textContent = msg;
        $('compact-status').textContent = msg;
      }
      if (event.type === 'paragraph' && busy && overlaySession && active) {
        if (firstDelta) { $('output').value = ''; overlaySession.texts = new Map(); firstDelta = false; }
        overlaySession.texts = overlaySession.texts || new Map();
        overlaySession.texts.set(event.paragraph.id, event.paragraph.runs.map(run => run.text).join(''));
        $('output').value = [...overlaySession.texts.values()].join('\n\n');
        if (!production) region.overlayEvent?.(event);
        if (overlaySession) { overlaySession.count = event.count; overlaySession.total = event.total; } outputCount(); progress('streaming'); paragraphProgress();
      }
      if (event.type === 'paragraphUpdate' && busy && overlaySession && active && event.paragraph) {
        overlaySession.texts = overlaySession.texts || new Map();
        overlaySession.texts.set(event.paragraph.id, event.paragraph.runs.map(run => run.text).join(''));
        $('output').value = [...overlaySession.texts.values()].join('\n\n');
        if (!production) region.overlayEvent?.(event);
        outputCount();
      }
      if (event.type === 'replace' && busy && !canceled && active && !overlaySession) { firstDelta = false; $('output').value = event.text; outputCount(); progress('streaming'); }
      if (event.type === 'delta' && busy && !canceled && active) { if (firstDelta) { $('output').value = ''; firstDelta = false; } $('output').value += event.text; outputCount(); progress('streaming'); }
      if (event.type === 'done' && busy && active) { if (overlaySession && !canceled) overlaySession.completed = true; busy = false; outputCount(); progress(canceled ? 'canceled' : 'completed'); controls(); if (overlaySession) { paragraphProgress(); notice(overlaySession.completed ? 'Đã dịch xong. Đóng và mở lại Inkport để bắt đầu lại.' : 'Đã tạm dừng. Bấm Dịch tiếp để tiếp tục.'); return; } notice(userCanceled ? 'Đã hủy. Bản nháp được giữ.' : canceled ? 'Đã hủy. Giữ bản nháp; bản dịch chưa hoàn tất.' : 'Đã nhận bản dịch hoàn chỉnh. Có thể sửa và sao chép.', userCanceled ? 'warning' : canceled); }
      if (event.type === 'error') {
        if (active && event.code === 'SESSION_INVALID') discardOverlaySession();
        if (event.operation === 'promptsGet') { promptsReady = false; controls(); $('prompts-retry').hidden = false; notice('Không tải được kho prompt. ' + (event.message || '') + ' Bấm Tải lại kho prompt để thử lại.', true, 'template-notice'); return; }
        if (event.operation === 'promptSave') { pendingSaves.delete(event.requestId); $('template-create').disabled = pendingSaves.size > 0; }
        const translationError = event.operation === 'translate' || (!event.operation && active);
        if (translationError && active && busy) { busy = false; outputCount(); progress(canceled ? 'canceled' : 'error'); controls(); if (overlaySession) paragraphProgress(); }
        if (translationError && active && userCanceled) { notice(overlaySession ? 'Đã tạm dừng. Bấm Dịch tiếp để dịch phần còn lại. Đóng và mở lại Inkport để bắt đầu lại.' : 'Đã hủy. Bản nháp được giữ.', 'warning'); if (overlaySession) paragraphProgress(); return; }
        if (event.operation === 'status' || event.operation === 'models') connectionError = true;
        if (event.operation === 'promptSave' || !busy || (translationError && active)) notice((event.message || 'Lỗi kết nối.') + ' Bản nháp được giữ. Kiểm tra backend, ghép nối, phiên hoặc hạn mức rồi thử lại thủ công.', true, event.operation === 'promptSave' ? 'template-notice' : 'notice');
      }
    });
    const heartbeat = setInterval(() => send('heartbeat'), 20000);
    globalThis.__inkportClose = close; region.command('detect'); send('promptsGet'); reload();
    return { close, host };
  };
})();
