(() => {
  if (globalThis.__inkportClose) { globalThis.__inkportClose(); return; }
  const region = globalThis.InkportRegion({ trusted: true, production: true });
  const Comic = globalThis.InkportComic;
  const port = chrome.runtime.connect({ name: 'inkport-page' });
  let frame = null, closed = false, loadTimer = null, contextToken = null, contextURL = null;
  let comicPages = [], comicOverlay = null, comicSliceCanvases = new Map(), comicModeWatching = false, comicRescanTimer = null, comicScrollTimer = null;
  function mergeComicPages() {
    if (!Comic) return;
    const fresh = Comic.detectComicImages(document);
    if (!comicPages.length) {
      comicPages = fresh;
      return;
    }
    const known = new Set(comicPages.map(p => p.element));
    for (const item of fresh) {
      if (!known.has(item.element)) {
        comicPages.push({ id: `c${comicPages.length + 1}`, index: comicPages.length, element: item.element });
        known.add(item.element);
      }
    }
  }
  function emitComicState(requestId) {
    send({
      type: 'comicState',
      ...(requestId ? { requestId } : {}),
      count: comicPages.length,
      valid: comicPages.length > 0,
      message: comicPages.length
        ? `Đã nhận diện ${comicPages.length} trang truyện tranh.`
        : 'Không tìm thấy ảnh truyện tranh phù hợp trên trang này.'
    });
  }
  function onComicAssetLoad(event) {
    if (!comicModeWatching || closed || event.target?.tagName !== 'IMG') return;
    clearTimeout(comicRescanTimer);
    comicRescanTimer = setTimeout(() => {
      if (!comicModeWatching || closed || !Comic) return;
      const prev = comicPages.length;
      mergeComicPages();
      if (comicPages.length > prev) emitComicState();
      send({ type: 'comicWake' });
    }, 250);
  }
  function onComicScroll() {
    if (!comicModeWatching || closed || comicScrollTimer) return;
    comicScrollTimer = setTimeout(() => {
      comicScrollTimer = null;
      if (comicModeWatching && !closed) send({ type: 'comicWake' });
    }, 180);
  }
  document.addEventListener('load', onComicAssetLoad, true);
  window.addEventListener('scroll', onComicScroll, true);
  const send = event => { if (!closed) try { port.postMessage(event); } catch { close(); } };
  function close() {
    if (closed) return; closed = true;
    clearInterval(heartbeat); clearTimeout(loadTimer); clearTimeout(comicRescanTimer); clearTimeout(comicScrollTimer); observer.disconnect(); region.close();
    comicOverlay?.close(); comicOverlay = null; comicPages = []; comicSliceCanvases.clear(); comicModeWatching = false;
    document.removeEventListener('load', onComicAssetLoad, true);
    window.removeEventListener('scroll', onComicScroll, true);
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
    if (['paragraph','paragraphUpdate','overlaySettings','overlayClear'].includes(event.type)) {
      region.overlayEvent(event);
      if (event.type === 'overlaySettings') comicOverlay?.settings(event);
      if (event.type === 'overlayClear') { comicOverlay?.clear(); comicSliceCanvases.clear(); }
    }
    if (event.type === 'comicDetect' && Comic) {
      comicModeWatching = true;
      mergeComicPages();
      emitComicState(event.requestId);
    }
    if (event.type === 'comicPlanNext' && Comic) {
      mergeComicPages();
      const plan = Comic.pickNextComicPage(comicPages, {
        done: new Set(event.donePages || []),
        inFlight: new Set(event.inFlight || []),
        skip: new Set(event.skipPages || []),
        lookahead: 4,
        shortChapterMax: 8
      });
      send({
        type: 'comicNext',
        requestId: event.requestId,
        total: comicPages.length,
        nextPageIndex: plan.nextPageIndex,
        pendingCount: plan.pendingCount,
        waitingForScroll: plan.waitingForScroll,
        remainingCount: plan.remainingCount
      });
    }
    if (event.type === 'comicCapturePage' && Comic) {
      (async () => {
        if (!comicPages.length || event.redetect) comicPages = Comic.detectComicImages(document);
        const page = comicPages[event.pageIndex];
        if (!page || !page.element.isConnected) {
          send({ type: 'comicCaptured', requestId: event.requestId, pageIndex: event.pageIndex, ok: false, error: 'Trang truyện không còn trên màn hình.' });
          return;
        }
        const extracted = await Comic.extractImageSlices(page.element);
        if (extracted.ok) {
          comicSliceCanvases.set(event.pageIndex, extracted.slices.map(s => s.canvas));
          send({
            type: 'comicCaptured',
            requestId: event.requestId,
            pageIndex: event.pageIndex,
            ok: true,
            total: comicPages.length,
            slices: extracted.slices.map(({ sliceIndex, yOffsetRatio, heightRatio, dataUrl, candidates }) => ({ sliceIndex, yOffsetRatio, heightRatio, dataUrl, candidates }))
          });
          return;
        }
        if (extracted.notLoaded) {
          send({ type: 'comicCaptured', requestId: event.requestId, pageIndex: event.pageIndex, ok: false, notLoaded: true });
          return;
        }
        if (extracted.corsBlocked) {
          // Prefer fetching the full uncropped image via local backend (no CORS, works offscreen!).
          if (extracted.src && /^https?:\/\//.test(extracted.src)) {
            send({
              type: 'comicCaptured',
              requestId: event.requestId,
              pageIndex: event.pageIndex,
              ok: false,
              corsBlocked: true,
              imageUrl: extracted.src,
              referer: location.href,
              total: comicPages.length
            });
            return;
          }
          // Last-resort fallback (e.g. tainted <canvas>): only capture if most of the page is visible.
          const rect = page.element.getBoundingClientRect();
          const clampedTop = Math.max(0, rect.top);
          const clampedBottom = Math.min(innerHeight, rect.bottom);
          const visibleRatio = Math.max(0, clampedBottom - clampedTop) / Math.max(1, rect.height);
          if (rect.width <= 10 || rect.height <= 10 || visibleRatio < 0.85) {
            send({ type: 'comicCaptured', requestId: event.requestId, pageIndex: event.pageIndex, ok: false, deferred: true });
            return;
          }
          if (frame) frame.style.setProperty('visibility', 'hidden', 'important');
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          const clampedLeft = Math.max(0, rect.left);
          const clampedRight = Math.min(innerWidth, rect.right);
          send({
            type: 'comicCaptured',
            requestId: event.requestId,
            pageIndex: event.pageIndex,
            ok: false,
            corsBlocked: true,
            total: comicPages.length,
            rect: {
              left: clampedLeft, top: clampedTop,
              width: Math.max(1, clampedRight - clampedLeft),
              height: Math.max(1, clampedBottom - clampedTop),
              yOffsetRatio: Math.max(0, (clampedTop - rect.top) / Math.max(1, rect.height)),
              heightRatio: Math.min(1, Math.max(0.05, (clampedBottom - clampedTop) / Math.max(1, rect.height))),
              dpr: window.devicePixelRatio || 1
            }
          });
          return;
        }
        send({ type: 'comicCaptured', requestId: event.requestId, pageIndex: event.pageIndex, ok: false, error: extracted.error || 'Không đọc được ảnh truyện.' });
      })();
    }
    if (event.type === 'comicSliceDataUrl' && Comic) {
      (async () => {
        try {
          const slices = await Comic.extractSlicesFromDataUrl(event.dataUrl);
          comicSliceCanvases.set(event.pageIndex, slices.map(s => s.canvas));
          send({
            type: 'comicSliced',
            requestId: event.requestId,
            pageIndex: event.pageIndex,
            ok: true,
            slices: slices.map(({ sliceIndex, yOffsetRatio, heightRatio, dataUrl, candidates }) => ({ sliceIndex, yOffsetRatio, heightRatio, dataUrl, candidates }))
          });
        } catch (error) {
          send({ type: 'comicSliced', requestId: event.requestId, pageIndex: event.pageIndex, ok: false, error: error.message });
        }
      })();
    }
    if (event.type === 'comicCropCapture' && Comic) {
      if (frame) frame.style.removeProperty('visibility');
      (async () => {
        try {
          const img = await new Promise((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Không xử lý được ảnh chụp.'));
            el.src = event.screenshotDataUrl;
          });
          const dpr = event.rect?.dpr || window.devicePixelRatio || 1;
          const sx = Math.max(0, Math.round(event.rect.left * dpr));
          const sy = Math.max(0, Math.round(event.rect.top * dpr));
          const sw = Math.max(1, Math.min(img.width - sx, Math.round(event.rect.width * dpr)));
          const sh = Math.max(1, Math.min(img.height - sy, Math.round(event.rect.height * dpr)));
          const canvas = document.createElement('canvas');
          canvas.width = sw; canvas.height = sh;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
          const candidates = Comic.detectCandidateBubbles(canvas);
          const dataUrl = Comic.annotateSetOfMark(canvas, candidates);
          comicSliceCanvases.set(event.pageIndex, [canvas]);
          send({
            type: 'comicCropped',
            requestId: event.requestId,
            pageIndex: event.pageIndex,
            ok: true,
            slices: [{
              sliceIndex: 0,
              yOffsetRatio: event.rect?.yOffsetRatio ?? 0,
              heightRatio: event.rect?.heightRatio ?? 1,
              dataUrl,
              candidates
            }]
          });
        } catch (error) {
          send({ type: 'comicCropped', requestId: event.requestId, pageIndex: event.pageIndex, ok: false, error: error.message });
        }
      })();
    }
    if (event.type === 'comicRenderBubble' && Comic) {
      const page = comicPages[event.pageIndex];
      if (page && page.element.isConnected && event.bubble) {
        if (!comicOverlay) comicOverlay = Comic.createComicOverlay();
        const mapped = Comic.mapSliceBubbleToImage(event.bubble, {
          yOffsetRatio: event.yOffsetRatio ?? 0,
          heightRatio: event.heightRatio ?? 1
        });
        const canvases = comicSliceCanvases.get(event.pageIndex);
        const primaryCanvas = canvases?.length === 1 ? canvases[0] : null;
        comicOverlay.addPageBubble(page.element, mapped, primaryCanvas);
      }
    }
    if (event.type === 'comicRenderPage' && Comic) {
      const page = comicPages[event.pageIndex];
      if (page && page.element.isConnected) {
        if (!comicOverlay) comicOverlay = Comic.createComicOverlay();
        const mapped = [];
        for (const item of event.sliceResults || []) {
          for (const bubble of item.bubbles || []) {
            mapped.push(Comic.mapSliceBubbleToImage(bubble, item));
          }
        }
        const deduped = Comic.deduplicateBubbles(mapped);
        const canvases = comicSliceCanvases.get(event.pageIndex);
        const primaryCanvas = canvases?.length === 1 ? canvases[0] : null;
        comicOverlay.setPageBubbles(page.element, deduped, primaryCanvas);
      }
    }
    if (event.type === 'layout' && frame) frame.style.setProperty('height', event.collapsed ? (innerWidth <= 380 ? '148px' : '116px') : '100vh', 'important');
    if (event.type === 'close') close();
  });
  window.addEventListener('pagehide', close); globalThis.__inkportClose = close;
})();
