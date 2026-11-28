import { mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { createRequire } from 'node:module';
import yazl from 'yazl';
import { verifyBranding } from './verify-branding.mjs';
import { backendFiles, desktopFiles, extensionFiles } from './release-files.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2];
if (!['mac', 'win', 'extension'].includes(target)) throw Error('Chọn mac, win hoặc extension.');
const arch = process.argv.find(arg => arg.startsWith('--arch='))?.slice(7) || (target === 'mac' ? 'arm64' : 'x64');
if (target !== 'extension' && !((target === 'mac' && arch === 'arm64') || (target === 'win' && arch === 'x64')))
  throw Error('Chỉ hỗ trợ mac arm64 hoặc win x64.');
const metadata = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
await verifyBranding();
const releases = join(root, 'dist/releases');
await mkdir(releases, { recursive: true });
const unpacked = join(root, 'dist/inkport-extension');
await rm(unpacked, { recursive: true, force: true }); await mkdir(unpacked, { recursive: true });
for (const file of extensionFiles) { const destination = join(unpacked, file); await mkdir(dirname(destination), { recursive: true }); await copyFile(join(root, 'apps/extension', file), destination); }
const zip = new yazl.ZipFile();
for (const file of extensionFiles) zip.addFile(join(root, 'apps/extension', file), file);
zip.end();
const extensionPath = join(releases, `InkPort-extension-${JSON.parse(await readFile(join(root, 'apps/extension/manifest.json'), 'utf8')).version}.zip`);
await pipeline(zip.outputStream, createWriteStream(extensionPath));
await copyFile(extensionPath, join(root, 'dist/inkport-extension.zip'));
console.log(`Đã tạo ${extensionPath} và ${unpacked}`);
if (target !== 'extension') {
  const stage = join(root, 'dist/companion-app');
  await rm(stage, { recursive: true, force: true }); await mkdir(stage, { recursive: true });
  await writeFile(join(stage, 'package.json'), JSON.stringify({ name: 'inkport-companion', version: metadata.version,
    description: 'Ứng dụng InkPort chạy nền trên máy người dùng', author: 'InkPort', private: true, type: 'module', main: 'apps/desktop/src/main/index.mjs' }, null, 2));
  for (const [directory, files] of [['packages/backend', backendFiles], ['apps/desktop', desktopFiles]]) {
    for (const file of files) { const destination = join(stage, directory, file); await mkdir(dirname(destination), { recursive: true }); await copyFile(join(root, directory, file), destination); }
  }
  const require = createRequire(import.meta.url), config = require('../apps/desktop/build/electron-builder.cjs');
  const { build, Platform, Arch } = await import('electron-builder');
  process.env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
  await build({ projectDir: root, config, targets: (target === 'mac' ? Platform.MAC : Platform.WINDOWS).createTarget(undefined, Arch[arch]), publish: 'never' });
}
