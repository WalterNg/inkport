export const backendFiles = ['auth.mjs', 'server.mjs', 'extension-bridge.mjs'];
export const desktopFiles = [
  'src/main/index.mjs', 'src/main/secure-store.mjs', 'src/main/ipc.mjs', 'src/main/lifecycle.mjs',
  'src/main/platform/macos.mjs', 'src/main/platform/windows.mjs', 'src/preload/index.cjs',
  'src/renderer/index.html', 'src/renderer/style.css', 'src/renderer/app.js',
  'assets/icon-macos.png', 'assets/icon-windows.ico', 'assets/trayTemplate.png', 'assets/tray-windows.png',
];
export const extensionFiles = [
  'manifest.json', 'background.js', 'content.js', 'detector.js', 'region.js', 'frame.js',
  'highlight.css', 'panel.html', 'panel.js', 'options.html', 'options.js', 'options.css',
];
export const applicationFiles = ['package.json', ...desktopFiles.map(file => `apps/desktop/${file}`), ...backendFiles.map(file => `packages/backend/${file}`)];
