import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const paragraphs = await readFile(new URL('./paragraphs.js', import.meta.url), 'utf8');
const providers = await readFile(new URL('./providers.js', import.meta.url), 'utf8');
const code = await readFile(new URL('./background.js', import.meta.url), 'utf8');
export const tick = () => new Promise(resolve => setImmediate(resolve));
export function workerHarness(request = async url => Response.json(url.endsWith('/models') ? { models: [{ slug: 'test', name: 'Test' }] } : { enabled: true })) {
  const handlers = {}, calls = [], writes = [], storage = { pairingKey: 'secret-key', prompts: {} }, id = 'a'.repeat(32);
  let storageFailure = false;
  const chrome = { runtime: { id, getURL: p => `chrome-extension://${id}/${p}`,
    onInstalled: { addListener: fn => handlers.installed = fn }, onStartup: { addListener: fn => handlers.startup = fn },
    onMessage: { addListener: fn => handlers.message = fn }, onConnect: { addListener: fn => handlers.connect = fn } },
    storage: { local: { setAccessLevel: async v => writes.push(v),
      get: async key => { if (storageFailure) throw Error('storage failed'); return { [key]: structuredClone(storage[key]) }; },
      remove: async key => { if (storageFailure) throw Error('storage failed'); delete storage[key]; },
      set: async value => { if (storageFailure) throw Error('storage failed'); await tick(); Object.assign(storage, structuredClone(value)); writes.push(value); } } },
    contextMenus: { items: new Map(), async removeAll() { this.items.clear(); }, create(item) { if (this.items.has(item.id)) throw Error('duplicate menu'); this.items.set(item.id, item); }, onClicked: { addListener: fn => handlers.contextClick = fn } },
    action: { onClicked: { addListener: fn => handlers.action = fn } }, scripting: { insertCSS: async () => {}, executeScript: async () => {} } };
  vm.runInNewContext(paragraphs + '\n' + providers + '\n' + code, { importScripts() {}, chrome, AbortController, AbortSignal, TextDecoder, TextEncoder, ReadableStream, Response, setInterval: () => 1, clearInterval() {}, setTimeout, clearTimeout, URL,
    fetch: async (...args) => { calls.push(args); return request(...args); } });
  function port(name, sender, onEvent = () => {}) {
    let onMessage, onDisconnect, closed = false; const events = [];
    const server = { name, sender, postMessage(event) { if (closed) throw Error('closed'); events.push(event); onEvent(event); },
      disconnect() { if (closed) return; closed = true; onDisconnect?.(); },
      onMessage: { addListener: fn => onMessage = fn }, onDisconnect: { addListener: fn => onDisconnect = fn } };
    handlers.connect(server);
    return { events, send: value => onMessage?.(value), close: () => server.disconnect(), get rejected() { return closed; } };
  }
  function session(tabId = 9) {
    let fresh = { valid: true, text: 'test', count: 1 }, uiListener = () => {};
    const page = port('inkport-page', { id, tab: { id: tabId }, frameId: 0, url: 'https://novel.example/chapter' }, event => {
      if (event.type === 'validate') queueMicrotask(() => page.send({ type: 'validated', requestId: event.requestId, ...fresh }));
    });
    const ui = port('inkport-ui', { id, tab: { id: tabId }, frameId: 1, url: chrome.runtime.getURL('panel.html') }, event => uiListener(event));
    return { page, ui, setRegion(region) { fresh = region; page.send({ type: 'region', ...region }); },
      transport: { send: message => ui.send(message), onMessage(fn) { uiListener = fn; }, close: () => ui.close() } };
  }
  return { handlers, calls, writes, storage, id, chrome, port, session, failStorage(value = true) { storageFailure = value; } };
}
