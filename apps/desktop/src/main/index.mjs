import { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, shell, safeStorage, dialog } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPrototype } from '../../../../packages/backend/server.mjs';
import { PublicError } from '../../../../packages/backend/auth.mjs';
import { SecureStore, storageMessage } from './secure-store.mjs';
import { bindCommands } from './ipc.mjs';
import { boundedStop, installWindowLifecycle, showWindow } from './lifecycle.mjs';
import { platform as macos } from './platform/macos.mjs';
import { platform as windows } from './platform/windows.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const rendererURL = pathToFileURL(join(here, '../renderer/index.html')).href;
const platform = process.platform === 'darwin' ? macos : windows;
let window, tray, backend, starting, quitting = false, shutdown = false, startup = false, bootError = null;
// Giữ nguyên kho phiên/khóa hiện hữu dù tên hiển thị đổi thành InkPort.
app.setName('Inkport');
const legacyUserData = app.getPath('userData');
app.setName('InkPort');
app.setPath('userData', legacyUserData);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window) showWindow(window); });
  app.on('activate', () => { if (window) showWindow(window); });
  app.on('window-all-closed', () => {});
  app.on('before-quit', event => {
    if (shutdown) return;
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    boundedStop(async () => { if (backend) await backend.stop(); }).catch(() => {}).finally(() => { shutdown = true; tray?.destroy(); app.quit(); });
  });
  app.whenReady().then(async () => {
    // App data is intentionally independent of the prototype's .local directory.
    startup = platform.loginSettings(app);
    const dataDir = app.getPath('userData');
    const profileStore = new SecureStore(dataDir, safeStorage);
    const start = async () => {
      if (backend) return;
      if (starting) return starting;
      starting = (async () => {
        try { backend = await createPrototype({ dataDir, profileStore, companion: true }); bootError = null; }
        catch (error) { bootError = error.code === 'EADDRINUSE' ? 'Cổng 1455 đang được ứng dụng khác sử dụng. InkPort không kết nối hoặc đóng ứng dụng đó. Hãy giải phóng cổng rồi thử lại.' : storageMessage; }
      })();
      try { await starting; } finally { starting = null; }
    };
    const requireBackend = () => { if (!backend) { const error = Error(); error.publicMessage = bootError || 'Chương trình nền chưa sẵn sàng.'; throw error; } return backend; };
    const protect = action => async (...args) => { try { return await action(...args); } catch (error) { if (error instanceof PublicError) error.publicMessage = error.message; throw error; } };
    bindCommands(ipcMain, () => window, rendererURL, {
      status: protect(async () => {
        const state = backend ? await backend.connection.sessionStatus() : { connected: false };
        return { ...state, ready: Boolean(backend), paired: Boolean(backend?.extension.paired),
          pendingPairing: Boolean(backend?.extension.pendingCode && backend.extension.pendingCode.expiresAt > Date.now()), startup,
          error: bootError || state.error || null };
      }),
      retry: async () => { await start(); return { ready: Boolean(backend) }; },
      connect: protect(async () => {
        const url = new URL(requireBackend().connection.begin());
        if (url.origin !== 'https://auth.openai.com' || url.pathname !== '/api/accounts/authorize') throw Error();
        await shell.openExternal(url.href);
        return { opened: true };
      }),
      pair: protect(async () => requireBackend().extension.createCode()),
      logout: protect(async () => { const service = requireBackend(); await service.extension.cancelActive(); return service.connection.logout(); }),
      resetSession: async () => {
        if (backend) throw new PublicError('Dùng Đăng xuất khi backend đang hoạt động.');
        const { response } = await dialog.showMessageBox(window, { type: 'warning', title: 'Xóa phiên cục bộ',
          message: 'Xóa phiên ChatGPT đã lưu trên máy để đăng nhập lại?', detail: 'Không xóa prompt hoặc khóa ghép. Thao tác này không xác nhận thu hồi phiên từ xa trong ChatGPT.',
          buttons: ['Hủy', 'Xóa phiên'], defaultId: 0, cancelId: 0 });
        if (response !== 1) return { message: 'Đã hủy xóa phiên.' };
        await profileStore.remove(); await start(); return { message: 'Đã xóa phiên cục bộ. Hãy đăng nhập lại ChatGPT.' };
      },
      unpair: protect(async () => { await requireBackend().extension.unpair(); return { unpaired: true }; }),
      startup: async enabled => { platform.setStartup(app, enabled); startup = platform.loginSettings(app); return { enabled: startup }; },
      minimize: async () => { window.minimize(); },
      hide: async () => { window.hide(); },
      quit: async () => { setImmediate(() => app.quit()); return { quitting: true }; },
    });
    window = new BrowserWindow({ width: 1120, height: 850, minWidth: 520, minHeight: 650, frame: false, backgroundColor: '#faf7f1', title: 'InkPort', icon: join(here, '../../assets/icon-macos.png'), show: false,
      webPreferences: { preload: join(here, '../preload/index.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } });
    if (process.platform === 'darwin') app.dock?.setIcon(join(here, '../../assets/icon-macos.png'));
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('will-attach-webview', event => event.preventDefault());
    window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    installWindowLifecycle(app, window, () => quitting);
    let image = nativeImage.createFromPath(join(here, '../../assets', platform.trayAsset));
    if (process.platform === 'darwin') image.setTemplateImage(true);
    tray = new Tray(image);
    tray.setToolTip('InkPort — dịch khi bạn bấm');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Mở InkPort', click: () => showWindow(window) }, { type: 'separator' }, { label: 'Thoát InkPort', click: () => app.quit() }]));
    tray.on('click', () => showWindow(window));
    await window.loadURL(rendererURL);
    await start();
    const hidden = process.argv.includes('--hidden') || (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin);
    if (!hidden || bootError || !backend?.connection.profile) showWindow(window);
  }).catch(() => { app.exit(1); });
}
