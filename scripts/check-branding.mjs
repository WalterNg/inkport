// Kiểm tra tài nguyên thật bằng Chromium/Electron và xuất ảnh để đối chiếu trực quan.
import { app, BrowserWindow, session } from 'electron';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
async function run() {
app.commandLine.appendSwitch('disable-http-cache');
const watchdog = setTimeout(() => { console.error('Preview branding quá thời gian.'); app.exit(1); }, 45000);
const root = fileURLToPath(new URL('../', import.meta.url)), output = join(root, 'dist/branding-preview');
await mkdir(output, { recursive: true });
app.setPath('userData', join(output, 'profile'));
await mkdir(join(output, 'profile'), { recursive: true });
await app.whenReady();
session.defaultSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !details.url.startsWith('file:') && !details.url.startsWith('data:') && !details.url.startsWith('chrome-extension:') }));
const window = new BrowserWindow({ width: 520, height: 920, show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
const errors = []; window.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
const checkFonts = async (target = window) => target.webContents.executeJavaScript(`(async () => {
  for (const spec of ['400 16px "Be Vietnam Pro"','500 16px "Be Vietnam Pro"','600 16px "Be Vietnam Pro"','400 44px "Zhi Mang Xing"']) await document.fonts.load(spec);
  await document.fonts.ready;
  return [...document.fonts].map(face => ({family:face.family,status:face.status}));
})()`);
try {
  const base = pathToFileURL(join(root, 'apps/extension/')).href;
  const preview = join(output, 'extension.html');
  await writeFile(preview, `<!doctype html><html lang="vi"><head><meta charset="utf-8"><base href="${base}"><link rel="stylesheet" href="assets/brand.css"></head><body style="margin:0;background:#e4e9e4"></body></html>`);
  await window.loadFile(preview);
  await window.webContents.executeJavaScript(await readFile(join(root, 'apps/extension/panel.js'), 'utf8'));
  await window.webContents.executeJavaScript(`(() => {
    let receive; const state = { text:'第一章\\n\\n故事开始了。',count:2,valid:true };
    const panel = InkportPanel({send(){},onMessage(fn){receive=fn;},close(){}},{region:{state:()=>state,onChange(fn){fn(state);},command(){},close(){}}});
    receive({type:'prompts',prompts:{}}); receive({type:'models',models:[{slug:'demo',name:'GPT-6.2'}]}); receive({type:'status',enabled:true});
    globalThis.brandPanel = panel;
  })()`);
  const fonts = await checkFonts(); assert.equal(fonts.length, 4); assert.ok(fonts.every(face => face.status === 'loaded'));
  for (const width of [520, 320]) {
    window.setContentSize(width, 920);
    await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    const state = await window.webContents.executeJavaScript(`(async () => {
      const root=brandPanel.host.shadowRoot, image=root.querySelector('.brand-icon'); await image.decode();
      const wordmark=root.querySelector('.brand-wordmark'), close=root.getElementById('close');
      return { imageLoaded:image.naturalWidth>0, wordmark:wordmark.textContent, font:getComputedStyle(wordmark).fontFamily,
        fits:wordmark.getBoundingClientRect().right <= close.getBoundingClientRect().left - 30,
        scrolls:root.querySelector('.panel').scrollWidth>root.querySelector('.panel').clientWidth };
    })()`);
    assert.equal(state.imageLoaded,true); assert.equal(state.wordmark,'InkPort墨'); assert.match(state.font,/Zhi Mang Xing/); assert.equal(state.fits,true); assert.equal(state.scrolls,false);
    await writeFile(join(output, `extension-${width}.png`), (await window.webContents.capturePage()).toPNG());
    if(width===520) await writeFile(join(output,'header.png'), (await window.webContents.capturePage({x:54,y:16,width:448,height:72})).toPNG());
  }
  window.setContentSize(520,920);
  await window.webContents.executeJavaScript(`brandPanel.host.shadowRoot.getElementById('settings-tab').click(); new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
  await new Promise(resolve => setTimeout(resolve, 150));
  await writeFile(join(output,'settings.png'), (await window.webContents.capturePage()).toPNG());
  await window.webContents.executeJavaScript('brandPanel.close()');
  // Nạp extension thật để kiểm chứng getURL và CSP chrome-extension.
  const extension = await session.defaultSession.extensions.loadExtension(join(root, 'dist/inkport-extension'));
  await window.loadURL(`chrome-extension://${extension.id}/panel.html`);
  const extensionFonts = await checkFonts();
  assert.equal(extensionFonts.length,4); assert.ok(extensionFonts.every(face => face.status === 'loaded'));
  assert.equal(await window.webContents.executeJavaScript(`(async()=>{const image=document.querySelector('[data-inkport="panel"]').shadowRoot.querySelector('.brand-icon');await image.decode();return image.src.startsWith('chrome-extension:') && image.naturalWidth===128;})()`),true);
  await writeFile(join(output,'extension-origin.png'),(await window.webContents.capturePage()).toPNG());
  // Trang desktop gốc giữ nguyên CSP; preload chỉ mô phỏng trạng thái chưa đăng nhập.
  const preload = join(output,'preview-preload.cjs');
  await writeFile(preload, `const {contextBridge}=require('electron'); contextBridge.exposeInMainWorld('inkport',{status:async()=>({ready:true,connected:false,paired:false,startup:false})});`);
  const desktop = new BrowserWindow({width:620,height:760,show:false,webPreferences:{preload,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  try {
    desktop.webContents.on('console-message', event => { if(event.level==='error') errors.push(event.message); });
    await desktop.loadFile(join(root,'apps/desktop/src/renderer/index.html'));
    const desktopFonts = await checkFonts(desktop); assert.equal(desktopFonts.length,4); assert.ok(desktopFonts.every(face=>face.status==='loaded'));
    assert.equal(await desktop.webContents.executeJavaScript(`(async()=>{const image=document.querySelector('.mark');await image.decode();return image.naturalWidth;})()`),1024);
    assert.match(await desktop.webContents.executeJavaScript(`getComputedStyle(document.querySelector('.brand-wordmark')).fontFamily`),/Zhi Mang Xing/);
    await writeFile(join(output,'desktop.png'),(await desktop.webContents.capturePage()).toPNG());
  } finally {desktop.destroy();}
  assert.deepEqual(errors,[]);
  console.log('PASS: 4 font cục bộ, icon extension/desktop, wordmark không tràn ở 320px/520px. Ảnh tại dist/branding-preview.');
} finally { clearTimeout(watchdog); window.destroy(); app.quit(); }
}
run().catch(error => { console.error(error); app.exit(1); });
