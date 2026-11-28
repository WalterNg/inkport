import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
export const downloadNames = [
  'InkPort-Windows-x64.exe',
  'InkPort-macOS-arm64.dmg',
  'InkPort-macOS-x64.dmg',
  'InkPort-extension.zip',
];

export function validateTag(tag, version) {
  if (!/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(tag ?? '') || tag !== `v${version}`)
    throw Error('Tag phải có dạng vX.Y.Z và khớp version trong package.json.');
}

export async function prepareDownloads(root, target, arch) {
  if (!((target === 'mac' && ['arm64', 'x64'].includes(arch)) || (target === 'win' && arch === 'x64')))
    throw Error('Chỉ hỗ trợ mac arm64, mac x64 hoặc win x64.');
  const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const plan = [[`InkPort-${version}-${target}-${arch}-unsigned.${target === 'mac' ? 'dmg' : 'exe'}`,
    target === 'mac' ? `InkPort-macOS-${arch}.dmg` : 'InkPort-Windows-x64.exe']];
  // Chỉ một runner cung cấp extension, tránh ghi đè khi gộp artifact.
  if (target === 'mac' && arch === 'arm64') {
    const manifest = JSON.parse(await readFile(join(root, 'apps/extension/manifest.json'), 'utf8'));
    plan.push([`InkPort-extension-${manifest.version}.zip`, 'InkPort-extension.zip']);
  }
  for (const [source] of plan) {
    const info = await stat(join(root, 'dist/releases', source));
    if (!info.isFile() || !info.size) throw Error(`Bộ cài thiếu hoặc rỗng: ${source}`);
  }
  const output = join(root, 'dist/downloads');
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  for (const [source, name] of plan) await copyFile(join(root, 'dist/releases', source), join(output, name));
  return plan.map(([, name]) => name);
}

export async function verifyDownloads(directory) {
  const files = (await readdir(directory)).filter(name => name !== 'SHA256SUMS.txt').sort();
  if (JSON.stringify(files) !== JSON.stringify([...downloadNames].sort()))
    throw Error('Phải có đúng 4 file tải: Windows, Mac arm64, Mac x64 và extension.');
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
    else throw Error('Dùng: tag | prepare <mac|win> <arm64|x64> | verify.');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
