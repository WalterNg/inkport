import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, readFile, rename, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isAbsolute, join, relative, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { crc32 } from 'node:zlib';
import yazl from 'yazl';
import yauzl from 'yauzl';
import { extensionFiles } from './release-files.mjs';

async function regularSource(root, path) {
  const name = relative(root, path);
  if (!name || name === '..' || name.startsWith(`..${sep}`) || isAbsolute(name)) throw Error('Nguồn nằm ngoài project.');
  let current = root, info;
  for (const component of name.split(sep)) {
    current = join(current, component);
    info = await lstat(current);
    if (info.isSymbolicLink()) throw Error(`Không đóng gói nguồn symlink: ${name}`);
  }
  if (!info.isFile() || !info.size) throw Error(`File nguồn thiếu, rỗng hoặc không phải file thường: ${name}`);
  return info;
}

async function layout(root, target, arch) {
  if (!((target === 'mac' && arch === 'arm64') || (target === 'win' && arch === 'x64')))
    throw Error('Chỉ hỗ trợ mac arm64 hoặc win x64.');
  const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const manifestPath = join(root, 'apps/extension/manifest.json');
  await regularSource(root, manifestPath);
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const installer = target === 'mac' ? 'InkPort-macOS-arm64.dmg' : 'InkPort-Windows-x64.exe';
  const guide = Buffer.from([
    `InkPort ${version} — ${target === 'mac' ? 'Mac Apple Silicon (M1 trở lên)' : 'Windows x64'}`,
    '',
    `1. Mở ${installer} để cài ứng dụng InkPort.`,
    ...(target === 'mac' ? ['   Trong cửa sổ DMG, kéo InkPort vào Applications.'] : []),
    ...(target === 'mac' ? ['   Nếu bị chặn khi mở, kiểm tra System Settings → Privacy & Security.'] :
      ['   Windows có thể cảnh báo nhà phát hành chưa xác định; chỉ tiếp tục với bản lấy từ nguồn bạn tin cậy.']),
    '2. Giữ thư mục chrome-extension tại một vị trí cố định trên máy.',
    `   Cần Chrome ${manifest.minimum_chrome_version ?? '124'} trở lên; cập nhật Chrome nếu tiện ích báo không tương thích.`,
    '3. Mở chrome://extensions trong Chrome và bật Developer mode.',
    '4. Bấm Load unpacked, chọn thư mục chrome-extension chứa manifest.json.',
    '5. Mở InkPort, đăng nhập ChatGPT, tạo mã ghép và nhập mã trong Tùy chọn của extension.',
    '',
    'Khi cập nhật, thay nội dung trong thư mục extension đã nạp rồi bấm Reload;',
    'giữ nguyên đường dẫn để giữ ID extension và prompt đã lưu.',
    'Bộ cài dùng thử chưa ký số; bản macOS chưa notarize.',
    'Hướng dẫn: https://github.com/WalterNg/inkport#cài-đặt-và-kết-nối',
    '',
  ].join('\n'));
  const files = [
    { name: installer, path: join(root, 'dist/releases', `InkPort-${version}-${target}-${arch}-unsigned.${target === 'mac' ? 'dmg' : 'exe'}`), compress: false },
    ...extensionFiles.map(file => ({ name: `chrome-extension/${file}`, path: join(root, 'apps/extension', file), compress: true })),
    { name: 'HUONG-DAN.txt', content: guide },
  ];
  for (const file of files.filter(file => file.path)) {
    await regularSource(root, file.path);
  }
  return files;
}

async function hash(stream) {
  const digest = createHash('sha256');
  let checksum = 0;
  for await (const chunk of stream) { digest.update(chunk); checksum = crc32(chunk, checksum); }
  return { sha256: digest.digest('hex'), crc32: checksum };
}

export async function verifyDownloadBundle(path, root, target, arch) {
  const expected = new Map((await layout(root, target, arch)).map(file => [file.name, file]));
  const zip = await new Promise((resolve, reject) => yauzl.open(path,
    { lazyEntries: true, strictFileNames: true, validateEntrySizes: true }, (error, result) => error ? reject(error) : resolve(result)));
  const seen = new Set();
  try {
    await new Promise((resolve, reject) => {
      const fail = error => { zip.close(); reject(error); };
      zip.on('error', fail);
      zip.on('end', () => seen.size === expected.size ? resolve() : fail(Error('Gói ZIP thiếu bộ cài, hướng dẫn hoặc file extension.')));
      zip.on('entry', entry => {
        (async () => {
          const file = expected.get(entry.fileName);
          const type = (entry.externalFileAttributes >>> 16) & 0o170000;
          if (!file || seen.has(entry.fileName) || (type !== 0 && type !== 0o100000) || (entry.externalFileAttributes & 0x10) !== 0)
            throw Error(`File ZIP ngoài allowlist, trùng hoặc không phải file thường: ${entry.fileName}`);
          const size = file.content ? file.content.length : (await lstat(file.path)).size;
          if (entry.uncompressedSize !== size) throw Error(`File ZIP sai kích thước: ${entry.fileName}`);
          const stream = await new Promise((resolveStream, rejectStream) => zip.openReadStream(entry,
            (error, result) => error ? rejectStream(error) : resolveStream(result)));
          const actual = await hash(stream);
          if (actual.crc32 !== entry.crc32) throw Error(`File ZIP sai CRC: ${entry.fileName}`);
          const original = file.content ? createHash('sha256').update(file.content).digest('hex') : (await hash(createReadStream(file.path))).sha256;
          if (actual.sha256 !== original) throw Error(`File ZIP khác source: ${entry.fileName}`);
          seen.add(entry.fileName);
          zip.readEntry();
        })().catch(fail);
      });
      zip.readEntry();
    });
  } finally { zip.close(); }
}

export async function createDownloadBundle(root, target, arch, name) {
  const files = await layout(root, target, arch);
  const output = join(root, 'dist/downloads');
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  const path = join(output, name), temporary = `${path}.tmp`, zip = new yazl.ZipFile();
  zip.on('error', error => zip.outputStream.destroy(error));
  try {
    for (const file of files) {
      if (file.content) zip.addBuffer(file.content, file.name);
      else zip.addFile(file.path, file.name, { compress: file.compress });
    }
    zip.end();
    await pipeline(zip.outputStream, createWriteStream(temporary));
    await rename(temporary, path);
    await verifyDownloadBundle(path, root, target, arch);
  } catch (error) {
    await rm(path, { force: true });
    throw error;
  } finally { await rm(temporary, { force: true }); }
}
