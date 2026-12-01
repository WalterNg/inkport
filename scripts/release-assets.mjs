import { copyFile, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
export const downloadNames = [
  'InkPort-Windows-x64.zip',
  'InkPort-macOS-arm64.zip',
  'InkPort-Windows-x64.exe',
  'InkPort-macOS-arm64.dmg',
];

export function validateTag(tag, version) {
  if (!/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(tag ?? '') || tag !== `v${version}`)
    throw Error('Tag phải có dạng vX.Y.Z và khớp version trong package.json.');
}

export async function prepareDownloads(root, target, arch) {
  if (!((target === 'mac' && arch === 'arm64') || (target === 'win' && arch === 'x64')))
    throw Error('Chỉ hỗ trợ mac arm64 hoặc win x64.');
  // Chỉ runner build cần thư viện ZIP; bước check tag/publish vẫn chạy không cần npm ci.
  const { createDownloadBundle } = await import('./download-bundles.mjs');
  const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const zipName = target === 'mac' ? downloadNames[1] : downloadNames[0];
  const installerName = target === 'mac' ? downloadNames[3] : downloadNames[2];
  const suffix = target === 'mac' ? 'dmg' : 'exe';
  await createDownloadBundle(root, target, arch, zipName);
  await copyFile(
    join(root, 'dist/releases', `InkPort-${version}-${target}-${arch}-unsigned.${suffix}`),
    join(root, 'dist/downloads', installerName)
  );
  return [zipName, installerName];
}

export async function verifyDownloads(directory) {
  const files = (await readdir(directory)).filter(name => name !== 'SHA256SUMS.txt').sort();
  if (JSON.stringify(files) !== JSON.stringify([...downloadNames].sort()))
    throw Error('Phải có đúng 4 file tải: 2 gói ZIP kèm extension và 2 bộ cài rời (.exe, .dmg).');
  const lines = [];
  for (const name of files) {
    const path = join(directory, name), info = await stat(path);
    if (!info.isFile() || !info.size) throw Error(`File tải thiếu hoặc rỗng: ${name}`);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    lines.push(`${hash.digest('hex')}  ${name}`);
  }
  await writeFile(join(directory, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`);
  return files;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [command, target, arch] = process.argv.slice(2);
    if (command === 'tag') {
      const { version } = JSON.parse(await readFile(join(projectRoot, 'package.json'), 'utf8'));
      validateTag(process.env.RELEASE_TAG, version);
    } else if (command === 'prepare') console.log(await prepareDownloads(projectRoot, target, arch));
    else if (command === 'verify') console.log(await verifyDownloads(join(projectRoot, 'dist/downloads')));
    else throw Error('Dùng: tag | prepare mac arm64 | prepare win x64 | verify.');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
