(() => {
  if (globalThis.__inkportClose) { globalThis.__inkportClose(); return; }
  const region = globalThis.InkportRegion({ trusted: true, production: true });
  const port = chrome.runtime.connect({ name: 'inkport-page' });
  let frame = null, closed = false, loadTimer = null, contextToken = null, contextURL = null;
  const send = event => { if (!closed) try { port.postMessage(event); } catch { close(); } };
  function close() {
    if (closed) return; closed = true;
    clearInterval(heartbeat); clearTimeout(loadTimer); observer.disconnect(); region.close();
    window.removeEventListener('pagehide', close);
    document.removeEventListener('contextmenu', captureContext, true);
    window.removeEventListener('pointerdown', invalidateContext, true);
    window.removeEventListener('scroll', invalidateContext, true); window.removeEventListener('resize', invalidateContext); contextToken = null;
    try { port.postMessage({ type: 'close' }); port.disconnect(); } catch {}
    frame?.remove(); globalThis.__inkportClose = null;
  }
  const heartbeat = setInterval(() => send({ type: 'heartbeat' }), 20000);
  const observer = new MutationObserver(() => { if (frame && !frame.isConnected) close(); });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  function invalidateContext(event) {
    if (event.type === 'pointerdown' && !event.isTrusted) return;
    if (!contextToken) return;
    contextToken = null; contextURL = null;
    send({ type: 'contextCandidate', token: null });
  }
  window.addEventListener('pointerdown', invalidateContext, true);
  window.addEventListener('scroll', invalidateContext, true); window.addEventListener('resize', invalidateContext);
  function captureContext(event) {
    contextToken = null; contextURL = null;
    const ready = region.captureContext(event);
    if (ready) { contextToken = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join(''); contextURL = location.href; }
    send({ type: 'contextCandidate', token: contextToken, pageURL: contextURL });
  }
  document.addEventListener('contextmenu', captureContext, true);
  region.onChange(event => { contextToken = null; send(event); });
  port.onDisconnect.addListener(close);
  port.onMessage.addListener(event => {
    if (closed) return;
    if (event.type === 'pageReady' && !frame) {
      frame = document.createElement('iframe'); frame.dataset.inkport = 'frame'; frame.title = 'Inkport · Dịch chương';
      frame.src = chrome.runtime.getURL('panel.html'); frame.allow = 'clipboard-write';
      frame.style.cssText = 'position:fixed!important;right:0!important;top:0!important;width:min(480px,100vw)!important;height:100vh!important;border:0!important;z-index:2147483647!important;background:transparent!important;color-scheme:light!important;';
      document.documentElement.append(frame); region.command('detect');
      loadTimer = setTimeout(() => {
        if (closed) return;
        const note = document.createElement('div'); note.dataset.inkport = 'unavailable'; note.setAttribute('role', 'status');
        note.textContent = 'Inkport chưa mở được bảng dịch trên trang này. Hãy kiểm tra extension, tải lại trang rồi thử lại.';
        note.style.cssText = 'position:fixed;bottom:16px;left:16px;z-index:2147483647;background:#fff;color:#85301e;padding:16px;max-width:400px;border:1px solid #aaa;';
        close(); document.documentElement.append(note); setTimeout(() => note.remove(), 12000);
      }, 10000);
    }
    if (event.type === 'uiReady') clearTimeout(loadTimer);
    if (event.type === 'contextBoundary') {
      const valid = contextToken && event.token === contextToken && contextURL === location.href;
      contextToken = null;
      if (valid) region.applyContext(event.kind);
    }
    if (event.type === 'regionCommand') region.command(event.command);
    if (event.type === 'validate') {
      try { send({ type: 'validated', requestId: event.requestId, ...region.state(), ...(event.mode === 'overlay' ? { paragraphs: region.prepareOverlay(event.requestId, event.resume === true) } : {}) }); }
      catch (error) { send({ type: 'validated', requestId: event.requestId, valid: false, message: error.message }); }
    }
    if (['paragraph','paragraphUpdate','overlaySettings','overlayClear'].includes(event.type)) region.overlayEvent(event);
    if (event.type === 'layout' && frame) frame.style.setProperty('height', event.collapsed ? (innerWidth <= 380 ? '148px' : '116px') : '100vh', 'important');
    if (event.type === 'close') close();
  });
  window.addEventListener('pagehide', close); globalThis.__inkportClose = close;
})();
