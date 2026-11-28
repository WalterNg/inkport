import { app, BrowserWindow, safeStorage } from 'electron';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { SecureStore } from '../src/main/secure-store.mjs';

async function run() {
const second = process.argv.includes('--second');
const supplied = process.argv.find(arg => arg.startsWith('--profile='))?.slice(10);
const directory = supplied || await mkdtemp(join(tmpdir(), 'inkport-electron-smoke-'));
app.setPath('userData', directory);
const timeout = setTimeout(() => { console.error('Smoke quá thời gian'); app.exit(1); }, 45000);
if (second) {
  await import('../src/main/index.mjs');
} else {
  let window;
  const created = new Promise(resolve => app.once('browser-window-created', (_event, value) => { window = value; value.webContents.once('did-finish-load', resolve); }));
  await import('../src/main/index.mjs');
  await created;
  try {
    const invoke = (method, value) => window.webContents.executeJavaScript(`window.inkport[${JSON.stringify(method)}](${value === undefined ? '' : JSON.stringify(value)})`);
    await invoke('retry');
    const state = await invoke('status');
    const portBusy = Boolean(state.error?.includes('Cổng 1455'));
    if (state.error && !portBusy) throw Error(state.error);
    assert.equal(state.connected, false); assert.equal(state.startup, false);
    const preferences = window.webContents.getLastWebPreferences();
    assert.equal(preferences.sandbox, true); assert.equal(preferences.contextIsolation, true); assert.equal(preferences.nodeIntegration, false);
    assert.equal(await window.webContents.executeJavaScript('typeof require'), 'undefined');
    window.show();
    await invoke('minimize'); await new Promise(resolve=>setTimeout(resolve,150)); assert.equal(window.isMinimized(),true);
    window.restore(); await new Promise(resolve=>setTimeout(resolve,150)); await invoke('hide'); await new Promise(resolve=>setTimeout(resolve,150)); assert.equal(window.isVisible(),false); window.show();
    console.log('PASS: IPC thu nhỏ và đóng về tray không hủy cửa sổ');
    const store = new SecureStore(directory,safeStorage);
    const profile = {access_token:'SMOKE-FAKE-ACCESS',scopes:[]};
    await store.save(profile); assert.deepEqual(await store.read(),profile);
    assert.equal((await readFile(store.path)).includes(Buffer.from('SMOKE-FAKE-ACCESS')),false); await store.remove();
    console.log('PASS: Electron 45.5.0, renderer sandbox/IPC, OS safeStorage async roundtrip');
    if (!portBusy) {
    const code = (await invoke('pair')).code, id = 'a'.repeat(32);
    const paired = await fetch('http://127.0.0.1:1455/extension/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,extensionId:id})});
    assert.equal(paired.status,200); const {key} = await paired.json();
    const headers = {'X-Inkport-Extension-Id':id,Authorization:`Bearer ${key}`};
    assert.equal((await fetch('http://127.0.0.1:1455/extension/status',{headers})).status,200);
    await invoke('unpair'); assert.equal((await fetch('http://127.0.0.1:1455/extension/status',{headers})).status,401);
    assert.equal((await invoke('logout')).localCleared,true);
    console.log('PASS: IPC tạo mã, HTTP ghép, status, hủy ghép thu hồi khóa, logout');
    } else {
      await assert.rejects(invoke('pair'), /Cổng 1455/);
      console.log('PASS: cổng 1455 bận, UI báo lỗi, IPC chặn ghép, không dùng process lạ; bỏ qua pairing live');
    }
    await window.webContents.executeJavaScript('refreshStatus()');
    if (portBusy) assert.match(await window.webContents.executeJavaScript('document.getElementById("status").textContent'), /Cổng 1455/);
    else assert.match(await window.webContents.executeJavaScript('document.getElementById("status").textContent'), /Chưa đăng nhập/);
    await writeFile(join(directory,'window.png'),(await window.webContents.capturePage()).toPNG());
    window.close(); assert.equal(window.isDestroyed(),false); assert.equal(window.isVisible(),false);
    const activated = new Promise(resolve => app.once('second-instance', resolve));
    const child=spawn(process.execPath,[fileURLToPath(import.meta.url),'--second',`--profile=${directory}`],{stdio:'ignore'});
    const exited = new Promise((resolve,reject) => { child.once('error',reject); child.once('exit',code=>code===0?resolve():reject(Error(`Second instance exit ${code}`))); });
    await Promise.all([activated,exited]); await new Promise(resolve=>setTimeout(resolve,100));
    assert.equal(window.isVisible(),true); assert.equal(BrowserWindow.getAllWindows().length,1);
    console.log('PASS: đóng cửa sổ vẫn chạy nền; process thứ hai kích hoạt process cũ');
    const result = {ok:true,portBusy,profile:directory,screenshot:join(directory,'window.png')};
    console.log(JSON.stringify(result));
    clearTimeout(timeout);
    await invoke('quit');
  } catch (error) { console.error(error.stack || error.message); clearTimeout(timeout); app.exit(1); }
}

}
run().catch(error => { console.error(error.message); app.exit(1); });
