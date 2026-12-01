export const brandingFiles = ['assets/brand.css', ...['BeVietnamPro-Regular.ttf', 'BeVietnamPro-Medium.ttf', 'BeVietnamPro-SemiBold.ttf', 'ZhiMangXing-Wordmark.ttf', 'OFL-BeVietnamPro.txt', 'OFL-ZhiMangXing.txt'].map(file => `assets/fonts/${file}`)];
export const backendFiles = ['auth.mjs', 'server.mjs', 'extension-bridge.mjs', 'comic.mjs', 'harness/index.mjs'];
export const desktopFiles = [
  'src/main/index.mjs', 'src/main/secure-store.mjs', 'src/main/ipc.mjs', 'src/main/lifecycle.mjs',
  'src/main/platform/macos.mjs', 'src/main/platform/windows.mjs', 'src/preload/index.cjs',
  'src/renderer/index.html', 'src/renderer/style.css', 'src/renderer/app.js',
  ...brandingFiles,
  'assets/plum-branch.svg', 'assets/mountain-banner.svg',
  'assets/icon-macos.png', 'assets/icon-windows.ico', 'assets/trayTemplate.png', 'assets/trayTemplate@2x.png', 'assets/tray-windows.png',
];
export const extensionFiles = [
  ...brandingFiles, 'assets/fonts/PatrickHand-Regular.ttf', ...[16, 32, 48, 128, 256].map(size => `assets/icons/icon-${size}.png`),
  'manifest.json', 'background.js', 'providers.js', 'content.js', 'detector.js', 'paragraphs.js', 'overlay.js', 'comic.js', 'region.js', 'frame.js',
  'highlight.css', 'panel.html', 'panel.js', 'options.html', 'options.js', 'options.css',
];
export const applicationFiles = ['package.json', ...desktopFiles.map(file => `apps/desktop/${file}`), ...backendFiles.map(file => `packages/backend/${file}`)];
