export function installWindowLifecycle(app, window, isQuitting) {
  window.on('close', event => { if (!isQuitting()) { event.preventDefault(); window.hide(); } });
}
export function showWindow(window) {
  if (window.isMinimized()) window.restore(); window.show(); window.focus();
}
export async function boundedStop(stop, milliseconds = 4000) {
  let timer;
  try { await Promise.race([Promise.resolve().then(stop), new Promise(resolve => { timer = setTimeout(resolve, milliseconds); })]); }
  finally { clearTimeout(timer); }
}
