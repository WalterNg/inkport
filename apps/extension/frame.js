(() => {
  const port = chrome.runtime.connect({ name: 'inkport-ui' });
  let listener = () => {}, regionListener = () => {}, closed = false;
  let state = { text: '', count: 0, valid: false };
  const send = event => { if (!closed) try { port.postMessage(event); } catch { listener({ type: 'error', operation: 'translate', message: 'Mất kết nối extension. Hãy đóng bảng rồi mở lại.' }); } };
  port.onMessage.addListener(event => {
    if (event.type === 'region') { state = event; regionListener(event); }
    else listener(event);
  });
  port.onDisconnect.addListener(() => { if (!closed) listener({ type: 'error', message: 'Mất kết nối với trang nguồn. Hãy đóng bảng và mở lại Inkport.' }); });
  const region = { state: () => state, onChange(fn) { regionListener = fn; }, command(command) { send({ type: 'regionCommand', command }); }, close() {} };
  const transport = { send, onMessage(fn) { listener = fn; }, close() { send({ type: 'close' }); closed = true; port.disconnect(); } };
  globalThis.InkportPanel(transport, { region, production: true });
  send({ type: 'regionGet' });
})();
