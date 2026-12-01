importScripts('paragraphs.js', 'providers.js');
const BACKEND = InkportProviders.LOCAL_BACKEND;
const storageReady = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
const optionsURL = chrome.runtime.getURL('options.html');
const panelURL = chrome.runtime.getURL('panel.html');
const pages = new Map();
const contextItems = { 'inkport-boundary-start': 'start', 'inkport-boundary-end': 'end' };
let menuQueue = Promise.resolve();
function registerContextMenus() {
  // Serialize startup/install so Chrome never sees duplicate item IDs.
  menuQueue = menuQueue.catch(() => {}).then(async () => {
    await chrome.contextMenus.removeAll();
    const shared = { contexts: ['page','selection','link'], documentUrlPatterns: ['http://*/*','https://*/*'] };
    chrome.contextMenus.create({ ...shared, id: 'inkport-boundary', title: 'InkPort' });
    for (const [id, kind] of Object.entries(contextItems)) chrome.contextMenus.create({ ...shared, id, parentId: 'inkport-boundary', title: kind === 'start' ? 'Chuyển Đầu đến đây' : 'Chuyển Cuối đến đây' });
  });
  return menuQueue;
}
chrome.runtime.onInstalled.addListener(details => {
  registerContextMenus();
  if (details?.reason === 'install') chrome.runtime.openOptionsPage?.().catch?.(() => {});
});
chrome.runtime.onStartup.addListener(registerContextMenus);
chrome.contextMenus.onClicked.addListener((info, tab) => {
  const record = pages.get(tab?.id);
  if (!record || record.closed) return;
  const token = record.contextToken; record.contextToken = null;
  const kind = Object.hasOwn(contextItems, info.menuItemId) ? contextItems[info.menuItemId] : null;
  if (!kind || !token || info.frameId !== 0 || info.editable || info.mediaType ||
      info.pageUrl !== record.contextURL || tab.url !== info.pageUrl || !record.region?.valid) return;
  post(record.page, { type: 'contextBoundary', kind, token });
});
let saveQueue = Promise.resolve();
let pairingGeneration = 0, pairingQueue = Promise.resolve(), pairingAbort = new AbortController();
function persistPairing(job) { const result = pairingQueue.catch(() => {}).then(job); pairingQueue = result; return result; }
const safePage = sender => sender?.id === chrome.runtime.id && sender.frameId === 0 && Number.isInteger(sender.tab?.id) && /^https?:\/\//.test(sender.url || '');
const safeFrame = sender => sender?.id === chrome.runtime.id && sender.url === panelURL && (sender.origin === undefined || sender.origin === `chrome-extension://${chrome.runtime.id}`) && Number.isInteger(sender.tab?.id) && sender.frameId > 0;
const failure = (e, operation, requestId) => ({ type: 'error', operation, requestId,
  message: e.name === 'AbortError' ? 'Đã hủy. Bản dịch chưa hoàn tất.' : e.message || 'Không thể kết nối Inkport. Hãy chạy chương trình nền và ghép lại.', code: e.code || '' });
function post(port, event) { try { port?.postMessage(event); return true; } catch { return false; } }
async function call(path, body, signal) {
  const generation = pairingGeneration, keySignal = pairingAbort.signal;
  await storageReady;
  const { pairingKey } = await chrome.storage.local.get('pairingKey');
  if (generation !== pairingGeneration) throw Error('Khóa ghép đã bị quên.');
  if (!pairingKey) throw Error('Chưa ghép nối. Mở Tùy chọn Inkport để nhập mã từ chương trình nền.');
  let response;
  try { response = await fetch(BACKEND + path, { method: body === undefined ? 'GET' : 'POST',
    signal: AbortSignal.any([keySignal, signal || AbortSignal.timeout(30000)]), redirect: 'error',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pairingKey}`, 'X-Inkport-Extension-Id': chrome.runtime.id },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
  catch (e) { if (e.name === 'AbortError') throw e; throw Error('Chương trình nền không chạy hoặc mất kết nối. Mở ứng dụng Inkport rồi thử lại.'); }
  if (!response.ok) {
    let result = {}; try { result = await response.json(); } catch {}
    const error = Error(result.error || `Kết nối trả HTTP ${response.status}. Hãy kiểm tra ghép nối và đăng nhập.`); error.code = result.code; throw error;
  }
  return response;
}
async function promptCollection() {
  await storageReady; const { prompts } = await chrome.storage.local.get('prompts');
  return prompts && typeof prompts === 'object' && !Array.isArray(prompts) ? prompts : {};
}
function savePrompt(name, prompt) {
  if (typeof name !== 'string' || !name.trim() || name.length > 120 || typeof prompt !== 'string' || !prompt.trim() || prompt.length > 8000) return Promise.reject(Error('Tên bộ hoặc prompt không hợp lệ.'));
  const job = saveQueue.catch(() => {}).then(async () => {
    const prompts = await promptCollection(); await chrome.storage.local.set({ prompts: { ...prompts, [name.trim()]: prompt } });
  });
  saveQueue = job; return job;
}
let providerQueue = Promise.resolve();
async function readProviderConfig() {
  await storageReady;
  const { providerConfig } = await chrome.storage.local.get('providerConfig');
  return InkportProviders.normalizeConfig(providerConfig);
}
function saveProviderConfig(patch) {
  const job = providerQueue.catch(() => {}).then(async () => {
    const current = await readProviderConfig();
    const next = InkportProviders.validateByokSave(patch, current);
    await chrome.storage.local.set({ providerConfig: next });
    return InkportProviders.sanitizePublicConfig(next);
  });
  providerQueue = job;
  return job;
}
async function activeProvider() {
  const config = await readProviderConfig();
  if (config.active === 'byok') return InkportProviders.createByokProvider(config.byok);
  return InkportProviders.createLocalBridgeProvider({ call });
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender?.id !== chrome.runtime.id || sender.url !== optionsURL ||
      !['pair', 'pairingStatus', 'forgetPairing', 'localPing', 'providerGet', 'providerSave', 'providerClearKey'].includes(message?.type)) return;
  (async () => {
    await storageReady;
    if (message.type === 'localPing') {
      try {
        await fetch(BACKEND + '/extension/status', {
          method: 'GET',
          redirect: 'error',
          signal: AbortSignal.timeout(1500),
          headers: { 'X-Inkport-Extension-Id': chrome.runtime.id },
        });
        return { running: true };
      } catch {
        return { running: false };
      }
    }
    if (message.type === 'providerGet') {
      const config = await readProviderConfig();
      const provider = config.active === 'byok'
        ? InkportProviders.createByokProvider(config.byok)
        : InkportProviders.createLocalBridgeProvider({ call });
      let status = null;
      if (config.active === 'byok') status = await provider.status();
      return { ok: true, config: InkportProviders.sanitizePublicConfig(config), status };
    }
    if (message.type === 'providerSave') {
      const config = await saveProviderConfig(message.config);
      return { ok: true, config };
    }
    if (message.type === 'providerClearKey') {
      const config = await saveProviderConfig({ byok: { clearKey: true }, ...(message.fallbackLocal ? { active: 'local-bridge' } : {}) });
      return { ok: true, config };
    }
    if (message.type === 'forgetPairing') {
      pairingGeneration++; pairingAbort.abort(); pairingAbort = new AbortController();
      for (const record of pages.values()) record.controller?.abort();
      await persistPairing(() => chrome.storage.local.remove('pairingKey'));
      return { ok: true };
    }
    if (message.type === 'pairingStatus') {
      const { pairingKey } = await chrome.storage.local.get('pairingKey');
      if (!pairingKey) return { paired: false };
      return { paired: true, status: await (await call('/extension/status')).json() };
    }
    const generation = pairingGeneration, keySignal = pairingAbort.signal;
    if (typeof message.code !== 'string' || !message.code.trim() || message.code.length > 200) throw Error('Mã ghép không hợp lệ.');
    const response = await fetch(BACKEND + '/extension/pair', { method: 'POST', redirect: 'error', signal: AbortSignal.any([keySignal, AbortSignal.timeout(30000)]), headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: message.code.trim(), extensionId: chrome.runtime.id }) });
    const result = await response.json(); if (!response.ok || typeof result.key !== 'string' || !result.key) throw Error(result.error || 'Không ghép được.');
    await persistPairing(async () => {
      if (generation !== pairingGeneration) throw Error('Đã quên khóa ghép.');
      await chrome.storage.local.set({ pairingKey: result.key });
    });
    if (generation !== pairingGeneration) throw Error('Đã quên khóa ghép.');
    return { ok: true };
  })().then(reply, e => reply({ error: e.message || 'Không kết nối được chương trình nền.' }));
  return true;
});
function dispose(record) {
  if (record.closed) return;
  record.closed = true; record.controller?.abort(); record.validation?.reject(Error('Trang đã đóng.'));
  if (record.comicPending) { for (const p of record.comicPending.values()) p.reject(Error('Trang đã đóng.')); record.comicPending.clear(); }
  clearInterval(record.timer);
  if (pages.get(record.tabId) === record) pages.delete(record.tabId);
  post(record.page, { type: 'close' });
  try { record.ui?.disconnect(); } catch {}
  try { record.page.disconnect(); } catch {}
}
function requestComicPage(record, payload, expectedType, signal, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    if (!record.comicPending) record.comicPending = new Map();
    const reqId = `${payload.requestId || 'comic'}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); record.comicPending?.delete(reqId); };
    const abort = () => { cleanup(); reject(Object.assign(Error('Đã hủy.'), { name: 'AbortError' })); };
    const timer = setTimeout(() => { cleanup(); reject(Error('Không đọc được ảnh truyện trên trang. Hãy thử lại.')); }, timeoutMs);
    record.comicPending.set(reqId, { requestId: reqId, expectedType, resolve(value) { cleanup(); resolve(value); }, reject(error) { cleanup(); reject(error); } });
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    if (!post(record.page, { ...payload, requestId: reqId })) { cleanup(); reject(Error('Trang nguồn mất kết nối.')); }
  });
}
function abortableSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(Object.assign(Error('Đã hủy.'), { name: 'AbortError' })); return; }
    const onAbort = () => { clearTimeout(timer); reject(Object.assign(Error('Đã hủy.'), { name: 'AbortError' })); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
async function readComicSliceStream(response, signal, onBubble) {
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = '', completed = false, bubbles = [], usage = null;
  const stopReader = () => { reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', stopReader, { once: true });
  try {
    while (true) {
      const chunk = await reader.read(); signal.throwIfAborted();
      buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
      let at;
      while ((at = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, at); buffer = buffer.slice(at + 1); if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event.type === 'comicBubble' && event.bubble) {
          bubbles.push(event.bubble);
          onBubble?.(event.bubble);
        }
        if (event.type === 'comicBubbles' && Array.isArray(event.bubbles)) bubbles = event.bubbles;
        if (event.type === 'error') throw Error(event.message || 'Lỗi dịch trang truyện.');
        if (event.type === 'done') { completed = true; usage = event.usage ?? null; return { bubbles, usage }; }
      }
      if (buffer.length > 4000000) throw Error('Khung dữ liệu vượt giới hạn.');
      if (chunk.done) break;
    }
    if (!completed) throw Error('Luồng kết thúc sớm; trang truyện chưa dịch xong.');
    return { bubbles, usage };
  } finally {
    signal.removeEventListener('abort', stopReader);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
async function translateComic(record, message) {
  if (record.controller) { post(record.ui, failure(Error('Một bản dịch đang chạy.'), 'translate', message.requestId)); return; }
  const own = new AbortController(); record.controller = own; record.comicActive = true;
  let terminal;
  const send = event => { if (!record.closed && !own.signal.aborted) post(record.ui, { ...event, operation: 'translate', requestId: message.requestId }); };
  try {
    const instructions = message.input?.instructions, model = message.input?.model;
    if (typeof instructions !== 'string' || !instructions.trim() || instructions.length > 8000 ||
        typeof model !== 'string' || !model.trim() || model.length > 200) {
      throw Error('Prompt hoặc model không hợp lệ.');
    }
    const config = JSON.stringify([instructions, model]);
    if (message.resume === true && record.comicSession) {
      if (record.comicSession.config !== config) {
        throw Object.assign(Error('Cấu hình dịch đã thay đổi. Hãy đổi chế độ hoặc mở lại Inkport để bắt đầu lại.'), { code: 'SESSION_INVALID' });
      }
      const detected = await requestComicPage(record, { type: 'comicDetect', requestId: message.requestId }, 'comicState', own.signal);
      if (detected.count > record.comicSession.total) record.comicSession.total = detected.count;
    } else {
      if (record.comicSession && message.resume !== true) {
        record.comicSession = null;
        post(record.page, { type: 'overlayClear' });
      }
      const detected = await requestComicPage(record, { type: 'comicDetect', requestId: message.requestId }, 'comicState', own.signal);
      if (!detected.valid || !detected.count) throw Error(detected.message || 'Không tìm thấy ảnh truyện tranh trên trang này.');
      record.comicSession = { config, total: detected.count, donePages: new Set(), contextLines: [] };
    }
    const session = record.comicSession;
    const inFlight = new Set();
    const tempSkip = new Set();
    let captureLock = Promise.resolve();
    send({ type: 'comicStart', count: session.donePages.size, total: session.total });
    if (session.donePages.size >= session.total) { terminal = { type: 'done' }; return; }

    let pickLock = Promise.resolve();
    const pickNextPage = () => {
      const next = pickLock.then(async () => {
        own.signal.throwIfAborted();
        const plan = await requestComicPage(record, {
          type: 'comicPlanNext',
          requestId: message.requestId,
          donePages: [...session.donePages],
          inFlight: [...inFlight],
          skipPages: [...tempSkip]
        }, 'comicNext', own.signal);
        if (plan.total > session.total) session.total = plan.total;
        if (plan.nextPageIndex >= 0) inFlight.add(plan.nextPageIndex);
        return plan;
      });
      pickLock = next.catch(() => {});
      return next;
    };

    const processPage = async pageIndex => {
      try {
        own.signal.throwIfAborted();
        let captured = await requestComicPage(record, { type: 'comicCapturePage', requestId: message.requestId, pageIndex }, 'comicCaptured', own.signal);
        if (!captured.ok && (captured.notLoaded || captured.deferred)) {
          tempSkip.add(pageIndex);
          return;
        }
        const provider = await activeProvider();
        if (!captured.ok && captured.corsBlocked && captured.imageUrl && provider.id === 'local-bridge') {
          const fetched = await provider.fetchImage({ url: captured.imageUrl, referer: captured.referer }, own.signal);
          own.signal.throwIfAborted();
          captured = await requestComicPage(record, { type: 'comicSliceDataUrl', requestId: message.requestId, pageIndex, dataUrl: fetched.dataUrl }, 'comicSliced', own.signal, 25000);
        } else if (!captured.ok && captured.corsBlocked && captured.rect && chrome.tabs?.captureVisibleTab) {
          // Serialize visible-tab screenshots so two workers don't collide on hiding the panel frame.
          const cropJob = captureLock.then(async () => {
            own.signal.throwIfAborted();
            const tab = await chrome.tabs.get(record.tabId);
            const screenshotDataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 82 });
            own.signal.throwIfAborted();
            return requestComicPage(record, { type: 'comicCropCapture', requestId: message.requestId, pageIndex, screenshotDataUrl, rect: captured.rect }, 'comicCropped', own.signal);
          });
          captureLock = cropJob.catch(() => {});
          captured = await cropJob;
        }
        if (!captured.ok || !Array.isArray(captured.slices) || !captured.slices.length) {
          throw Error(captured.error || `Không đọc được ảnh ở trang ${pageIndex + 1}.`);
        }

        const sliceResults = [];
        let pageBubbles = 0;
        for (const slice of captured.slices) {
          own.signal.throwIfAborted();
          const context = session.contextLines.slice(-10).join('\n').slice(-1200);
          const payload = {
            mode: 'comic',
            instructions,
            model,
            image: slice.dataUrl,
            context,
            pageIndex,
            sliceIndex: slice.sliceIndex,
            ...(Array.isArray(slice.candidates) && slice.candidates.length ? { candidates: slice.candidates } : {})
          };
          let bubbles = [];
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const response = await provider.translate(payload, own.signal);
              own.signal.throwIfAborted();
              ({ bubbles } = await readComicSliceStream(response, own.signal, bubble => {
                if (own.signal.aborted) return;
                post(record.page, {
                  type: 'comicRenderBubble',
                  requestId: message.requestId,
                  pageIndex,
                  sliceIndex: slice.sliceIndex,
                  yOffsetRatio: slice.yOffsetRatio,
                  heightRatio: slice.heightRatio,
                  bubble
                });
              }));
              break;
            } catch (err) {
              if (own.signal.aborted || err?.name === 'AbortError' || attempt === 1) throw err;
              await abortableSleep(400, own.signal);
            }
          }
          own.signal.throwIfAborted();
          sliceResults.push({
            sliceIndex: slice.sliceIndex,
            yOffsetRatio: slice.yOffsetRatio,
            heightRatio: slice.heightRatio,
            bubbles
          });
          pageBubbles += bubbles.length;
          for (const b of bubbles) {
            if (b.translation) session.contextLines.push(b.translation);
          }
        }
        if (session.contextLines.length > 24) session.contextLines = session.contextLines.slice(-24);
        post(record.page, { type: 'comicRenderPage', requestId: message.requestId, pageIndex, sliceResults });
        session.donePages.add(pageIndex);
        send({ type: 'comicProgress', count: session.donePages.size, total: session.total, pageIndex, bubbles: pageBubbles });
      } finally {
        inFlight.delete(pageIndex);
      }
    };

    const CONCURRENCY = 2;
    let waitingNotified = false;
    const waitForWakeOrTimeout = ms => new Promise((resolve, reject) => {
      if (own.signal.aborted) { reject(Object.assign(Error('Đã hủy.'), { name: 'AbortError' })); return; }
      const done = () => { clearTimeout(timer); own.signal.removeEventListener('abort', onAbort); record.comicWakers?.delete(done); resolve(); };
      const onAbort = () => { clearTimeout(timer); record.comicWakers?.delete(done); reject(Object.assign(Error('Đã hủy.'), { name: 'AbortError' })); };
      const timer = setTimeout(done, ms);
      if (!record.comicWakers) record.comicWakers = new Set();
      record.comicWakers.add(done);
      own.signal.addEventListener('abort', onAbort, { once: true });
    });
    const worker = async () => {
      while (!own.signal.aborted) {
        const plan = await pickNextPage();
        if (plan.nextPageIndex >= 0) {
          waitingNotified = false;
          await processPage(plan.nextPageIndex);
          continue;
        }
        if (inFlight.size > 0) {
          await waitForWakeOrTimeout(300);
          continue;
        }
        if (plan.waitingForScroll || tempSkip.size > 0 || plan.pendingCount > 0) {
          tempSkip.clear();
          if (!waitingNotified) {
            waitingNotified = true;
            send({ type: 'comicWaiting', count: session.donePages.size, total: session.total });
          }
          await waitForWakeOrTimeout(1200);
          continue;
        }
        break;
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, session.total)) }, () => worker()));
    terminal = { type: 'done' };
  } catch (e) {
    if (e.code === 'SESSION_INVALID') { record.comicSession = null; post(record.page, { type: 'overlayClear' }); }
    terminal = failure(e, 'translate', message.requestId);
  } finally {
    if (record.controller === own) { record.controller = null; record.comicActive = false; }
    if (!record.closed && terminal) post(record.ui, { ...terminal, operation: 'translate', requestId: message.requestId });
  }
}
function validateRegion(record, requestId, signal, mode, resume) {
  return new Promise((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); record.validation = null; };
    const abort = () => { cleanup(); reject(Object.assign(Error('Đã hủy.'), { name: 'AbortError' })); };
    const timer = setTimeout(() => { cleanup(); reject(Error('Không xác minh được vùng gốc. Đóng và mở lại Inkport.')); }, 5000);
    record.validation = { requestId, resolve(value) { cleanup(); resolve(value); }, reject(error) { cleanup(); reject(error); } };
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) { abort(); return; }
    if (!post(record.page, { type: 'validate', requestId, mode, resume })) { cleanup(); reject(Error('Trang nguồn mất kết nối.')); }
  });
}
async function translate(record, message) {
  // Một request bị từ chối không được xóa controller thuộc request khác.
  if (record.controller) { post(record.ui, failure(Error('Một bản dịch đang chạy.'), 'translate', message.requestId)); return; }
  const own = new AbortController(); record.controller = own;
  let terminal;
  const send = event => { if (!record.closed && !own.signal.aborted) post(record.ui, { ...event, operation: 'translate', requestId: message.requestId }); };
  try {
    const input = { text: message.input?.text, instructions: message.input?.instructions, model: message.input?.model, ...(message.input?.mode === 'overlay' ? {mode: 'overlay'} : {}) };
    for (const [key, limit] of [['text', 30000], ['instructions', 8000], ['model', 200]])
      if (typeof input?.[key] !== 'string' || !input[key].trim() || input[key].length > limit) throw Error('Nội dung, prompt hoặc model không hợp lệ.');
    if (input.mode === 'overlay' && record.session && message.resume !== true) throw Error('Phiên dịch đã có. Đóng và mở lại Inkport để bắt đầu lại.');
    const fresh = await validateRegion(record, message.requestId, own.signal, input.mode, message.resume === true);
    if (!fresh.valid || fresh.text !== input.text) throw Object.assign(Error('Vùng gốc đã thay đổi. Hãy nhận diện và kiểm tra lại trước khi dịch.'), {code: 'SESSION_INVALID'});
    let parser, overlayRemaining = null;
    if (input.mode === 'overlay') {
      if (!Array.isArray(fresh.paragraphs) || !fresh.paragraphs.length) throw Error('Không có cấu trúc đoạn hợp lệ.');
      const config = JSON.stringify([input.instructions, input.model]);
      if (message.resume === true && record.session) {
        if (record.session.text !== fresh.text || record.session.revision !== fresh.revision || record.session.config !== config || JSON.stringify(record.session.paragraphs) !== JSON.stringify(fresh.paragraphs)) {
          throw Object.assign(Error('Phiên dịch hoặc cấu hình đã thay đổi. Hãy nhận diện lại và bấm Dịch.'), {code: 'SESSION_INVALID'});
        }
      } else {
        if (record.session) throw Error('Phiên dịch đã có. Đóng và mở lại Inkport để bắt đầu lại.');
        record.session = {text: fresh.text, revision: fresh.revision, config, paragraphs: fresh.paragraphs, count: 0};
      }
      const session = record.session, offset = session.count;
      const remaining = session.paragraphs.slice(offset);
      overlayRemaining = remaining;
      send({ type: 'overlayStart', count: session.count, total: session.paragraphs.length });
      if (!remaining.length) { terminal = {type: 'done'}; return; }
      input.paragraphs = remaining.map((paragraph, i) => ({...paragraph, id: `p${i + 1}`}));
      input.text = input.paragraphs.map(paragraph => paragraph.runs.map(run => run.text).join('')).join('\n\n');
      parser = InkportParagraphs.parser(input.paragraphs, (paragraph, count) => {
        if (own.signal.aborted || record.session !== session) return;
        const mapped = {...paragraph, id: remaining[count - 1].id};
        session.count = offset + count;
        post(record.page, {type: 'paragraph', requestId: message.requestId, paragraph: mapped});
        send({type: 'paragraph', paragraph: mapped, count: session.count, total: session.paragraphs.length});
      });
    } else { record.session = null; post(record.page, {type: 'overlayClear'}); }
    const provider = await activeProvider();
    const response = await provider.translate(input, own.signal);
    own.signal.throwIfAborted();
    const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = '', completed = false;
    const stopReader = () => { reader.cancel().catch(() => {}); };
    own.signal.addEventListener('abort', stopReader, {once: true});
    try {
      while (true) {
        const chunk = await reader.read(); own.signal.throwIfAborted(); buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
        let at;
        while ((at = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, at); buffer = buffer.slice(at + 1); if (!line.trim()) continue;
          const event = JSON.parse(line);
          if (event.type === 'delta') { own.signal.throwIfAborted(); if (parser) parser.push(String(event.text || '')); else send({ type: 'delta', text: String(event.text || '') }); }
          if (event.type === 'replace' && !parser) { own.signal.throwIfAborted(); send({ type: 'replace', text: String(event.text || '') }); }
          if (event.type === 'paragraphUpdate' && parser && overlayRemaining && event.paragraph) {
            own.signal.throwIfAborted();
            const idx = input.paragraphs.findIndex(p => p.id === event.paragraph.id);
            if (idx >= 0 && Array.isArray(event.paragraph.runs) && event.paragraph.runs.length === input.paragraphs[idx].runs.length) {
              const mapped = { id: overlayRemaining[idx].id, runs: event.paragraph.runs.map(run => ({ text: String(run.text ?? ''), marks: Array.isArray(run.marks) ? [...run.marks] : [] })) };
              post(record.page, { type: 'paragraphUpdate', requestId: message.requestId, paragraph: mapped });
              send({ type: 'paragraphUpdate', paragraph: mapped });
            }
          }
          if (event.type === 'error') throw Error(event.message || 'Lỗi dịch.');
          if (event.type === 'done') { own.signal.throwIfAborted(); parser?.finish(); completed = true; terminal = {type: 'done', usage: event.usage}; return; }
        }
        if (buffer.length > 2000000) throw Error('Khung dữ liệu vượt giới hạn.');
        if (chunk.done) break;
      }
      if (!completed) throw Error('Luồng kết thúc sớm; bản dịch chưa hoàn tất.');
    } finally { own.signal.removeEventListener('abort', stopReader); await reader.cancel().catch(() => {}); reader.releaseLock(); }
  } catch (e) { if (e.code === 'SESSION_INVALID') { record.session = null; post(record.page, {type: 'overlayClear'}); } terminal = failure(e, 'translate', message.requestId); }
  finally {
    if (record.controller === own) record.controller = null;
    if (!record.closed && terminal) post(record.ui, {...terminal, operation: 'translate', requestId: message.requestId});
  }
}
chrome.runtime.onConnect.addListener(port => {
  if (port.name === 'inkport-page' && safePage(port.sender)) {
    const tabId = port.sender.tab.id;
    if (pages.has(tabId)) dispose(pages.get(tabId));
    const record = { tabId, page: port, ui: null, closed: false, controller: null, validation: null, lastBeat: Date.now(), region: null };
    pages.set(tabId, record);
    record.timer = setInterval(() => { if (Date.now() - record.lastBeat > 45000) dispose(record); }, 15000);
    port.onDisconnect.addListener(() => dispose(record));
    port.onMessage.addListener(message => {
      if (record.closed || !message) return;
      if (message.type === 'contextCandidate') {
        record.contextToken = typeof message.token === 'string' && /^[a-f0-9]{32}$/.test(message.token) && record.region?.valid && typeof message.pageURL === 'string' && /^https?:\/\//.test(message.pageURL) ? message.token : null;
        record.contextURL = record.contextToken ? message.pageURL : null;
      }
      if (message.type === 'heartbeat') { record.lastBeat = Date.now(); post(record.ui, { type: 'heartbeat' }); }
      if (message.type === 'region' || message.type === 'validated') {
        const region = { type: 'region', revision: message.revision, text: typeof message.text === 'string' ? message.text : '', count: Number(message.count) || 0,
          ...(message.type === 'validated' && Array.isArray(message.paragraphs) ? {paragraphs: message.paragraphs} : {}), valid: message.valid === true, message: typeof message.message === 'string' ? message.message : '', error: Boolean(message.error) };
        if (message.type === 'region') record.contextToken = null;
        if (message.type === 'region' && (!region.valid || region.revision !== record.region?.revision || region.text !== record.region?.text)) {
          record.session = null;
          if (!record.comicActive) record.controller?.abort();
        }
        record.region = region;
        if (message.type === 'validated' && record.validation?.requestId === message.requestId) record.validation.resolve(region);
        else if (message.type === 'region') { post(record.ui, region); if (!region.valid && !record.comicActive) record.controller?.abort(); }
      }
      if (message.type === 'comicWake') {
        if (record.comicWakers) { for (const wake of [...record.comicWakers]) wake(); }
      }
      if (message.type === 'comicState' || message.type === 'comicNext' || message.type === 'comicCaptured' || message.type === 'comicSliced' || message.type === 'comicCropped') {
        if (message.type === 'comicState') {
          const comic = { type: 'comicState', count: Number(message.count) || 0, valid: message.valid === true, message: typeof message.message === 'string' ? message.message : '' };
          record.comic = comic;
          post(record.ui, comic);
        }
        const pending = record.comicPending?.get(message.requestId);
        if (pending && pending.expectedType === message.type) {
          pending.resolve(message);
        }
      }
      if (message.type === 'close') dispose(record);
    });
    post(port, { type: 'pageReady' }); return;
  }
  if (port.name !== 'inkport-ui' || !safeFrame(port.sender)) { port.disconnect(); return; }
  const record = pages.get(port.sender.tab.id);
  if (!record || record.closed || record.ui) { port.disconnect(); return; }
  record.ui = port;
  post(record.page, { type: 'uiReady' });
  port.onDisconnect.addListener(() => dispose(record));
  port.onMessage.addListener(async message => {
    if (record.closed || !message || typeof message.type !== 'string') return;
    const { type, requestId } = message;
    try {
      if (type === 'heartbeat') { record.lastBeat = Date.now(); post(port, { type: 'heartbeat' }); return; }
      if (type === 'overlaySettings') { post(record.page, {type, visible: message.visible !== false, opacity: Number(message.opacity)}); return; }
      if (type === 'overlayClear') { record.session = null; record.comicSession = null; record.controller?.abort(); post(record.page, {type}); return; }
      if (type === 'comicDetect') { post(record.page, { type: 'comicDetect', requestId }); return; }
      if (type === 'cancel') { record.controller?.abort(); return; }
      if (type === 'close') { dispose(record); return; }
      if (type === 'layout') { post(record.page, { type: 'layout', collapsed: message.collapsed === true }); return; }
      if (type === 'regionCommand' && ['detect','start','end','selection'].includes(message.command)) { post(record.page, { type: 'regionCommand', command: message.command }); return; }
      if (type === 'regionGet') { if (record.region) post(port, record.region); else post(record.page, { type: 'regionCommand', command: 'detect' }); return; }
      if (type === 'promptsGet') { post(port, { type: 'prompts', requestId, prompts: await promptCollection() }); return; }
      if (type === 'promptSave') { await savePrompt(message.name, message.prompt); post(port, { type: 'saved', requestId }); return; }
      if (type === 'status' || type === 'models') {
        const provider = await activeProvider();
        post(port, { type, requestId, ...await provider[type]() });
        return;
      }
      if (type === 'translate') {
        if (message.input?.mode === 'comic') await translateComic(record, message);
        else await translate(record, message);
      }
    } catch (e) { if (!record.closed) post(port, failure(e, type, requestId)); }
  });
});
chrome.action.onClicked.addListener(async tab => {
  if (!tab.id || !/^https?:\/\//.test(tab.url || '')) { await chrome.runtime.openOptionsPage(); return; }
  try {
    await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ['highlight.css'] });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['detector.js', 'paragraphs.js', 'overlay.js', 'comic.js', 'region.js', 'content.js'] });
  } catch { await chrome.runtime.openOptionsPage(); }
});
