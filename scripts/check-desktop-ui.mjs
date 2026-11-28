// Render giao diện với trạng thái giả, không dùng tài khoản hoặc backend thật.
import { app, BrowserWindow } from 'electron';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import assert from 'node:assert/strict';
async function run() {
const watchdog = setTimeout(() => { console.error('Preview quá thời gian.'); app.exit(1); },30000);
const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'dist/desktop-preview');
await mkdir(output, { recursive:true });
await mkdir(join(output,'profile','Shared Dictionary','cache'),{recursive:true});
app.setPath('userData',join(output,'profile'));
await app.whenReady();
const preload = join(output,'preview-preload.cjs');
await writeFile(preload, `const {contextBridge,ipcRenderer}=require('electron');let state={ready:true,connected:false,paired:false,startup:false};ipcRenderer.on('preview:state',(_event,value)=>state=value);const api={status:async()=>state};for(const method of ['connect','pair','logout','unpair','retry','resetSession','quit','minimize','hide'])api[method]=async()=>({code:'123456',expiresAt:Date.now()+600000});api.startup=async enabled=>({enabled});contextBridge.exposeInMainWorld('inkport',api);`);
const window = new BrowserWindow({width:1120,height:850,frame:false,show:false,webPreferences:{preload,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
const errors=[]; window.webContents.on('console-message',event=>{if(event.level==='error') errors.push(event.message);});
try {
 await window.loadFile(join(root,'apps/desktop/src/renderer/index.html'));
 await window.webContents.executeJavaScript('document.fonts.ready');
 for(const [name,width,height,state] of [
  ['ready',1120,850,{ready:true,connected:true,enabled:true,paired:true,startup:true,email:'reader@example.test'}],
  ['setup',1120,850,{ready:true,connected:false,paired:false,startup:false}],
  ['compact',520,760,{ready:true,connected:true,enabled:true,paired:true,startup:true,email:'reader@example.test'}],
  ['error',1120,850,{ready:false,connected:false,paired:false,startup:false,error:'Cổng 1455 đang được ứng dụng khác sử dụng.'}],
 ]) {
  window.setContentSize(width,height); window.webContents.send('preview:state',state);
  await new Promise(resolve=>setTimeout(resolve,100));
  await window.webContents.executeJavaScript('refreshStatus()');
  await new Promise(resolve=>setTimeout(resolve,150));
  const metrics=await window.webContents.executeJavaScript(`({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,fonts:[...document.fonts].filter(face=>face.status==='loaded').length,progress:document.getElementById('setup-progress').value})`);
  assert.ok(metrics.scroll<=metrics.width,`Tràn ngang ${name}: ${JSON.stringify(metrics)}`);
  assert.equal(metrics.progress,Number(Boolean(state.connected&&state.enabled))+Number(Boolean(state.paired)));
  await writeFile(join(output,name+'.png'),(await window.webContents.capturePage()).toPNG());
 }
 assert.deepEqual(errors,[]); console.log('PASS: giao diện ready/setup/error, 520px và CSP không có lỗi. Ảnh tại dist/desktop-preview.');
} finally {clearTimeout(watchdog);window.destroy();app.quit();}
}
run().catch(error=>{console.error(error);app.exit(1);});
