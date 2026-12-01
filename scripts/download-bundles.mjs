import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, rename, rm } from 'node:fs/promises';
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

async function extensionLayout(root) {
  const manifestPath = join(root, 'apps/extension/manifest.json');
  await regularSource(root, manifestPath);
  const files = extensionFiles.map(file => ({
    name: `chrome-extension/${file}`,
    path: join(root, 'apps/extension', file),
    compress: true,
  }));
  for (const file of files) await regularSource(root, file.path);
  return files;
}

async function hash(stream) {
  const digest = createHash('sha256');
  let checksum = 0;
  for await (const chunk of stream) { digest.update(chunk); checksum = crc32(chunk, checksum); }
  return { sha256: digest.digest('hex'), crc32: checksum };
}

export async function stageInstaller(root, target, arch, name) {
  if (!((target === 'mac' && arch === 'arm64') || (target === 'win' && arch === 'x64')))
    throw Error('Chỉ hỗ trợ mac arm64 hoặc win x64.');
  const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const suffix = target === 'mac' ? 'dmg' : 'exe';
  const source = join(root, 'dist/releases', `InkPort-${version}-${target}-${arch}-unsigned.${suffix}`);
  await regularSource(root, source);
  const output = join(root, 'dist/downloads');
  await mkdir(output, { recursive: true });
  const destination = join(output, name), temporary = `${destination}.tmp`;
  try {
    await copyFile(source, temporary);
    await rename(temporary, destination);
    const [srcHash, dstHash] = await Promise.all([hash(createReadStream(source)), hash(createReadStream(destination))]);
    if (srcHash.sha256 !== dstHash.sha256) throw Error(`Bộ cài sao chép khác source: ${name}`);
  } catch (error) {
    await rm(destination, { force: true });
    throw error;
  } finally { await rm(temporary, { force: true }); }
}

export async function verifyExtensionBundle(path, root) {
  const expected = new Map((await extensionLayout(root)).map(file => [file.name, file]));
  const zip = await new Promise((resolve, reject) => yauzl.open(path,
    { lazyEntries: true, strictFileNames: true, validateEntrySizes: true }, (error, result) => error ? reject(error) : resolve(result)));
  const seen = new Set();
  try {
    await new Promise((resolve, reject) => {
      const fail = error => { zip.close(); reject(error); };
      zip.on('error', fail);
      zip.on('end', () => seen.size === expected.size ? resolve() : fail(Error('Gói ZIP thiếu file extension.')));
      zip.on('entry', entry => {
        (async () => {
          const file = expected.get(entry.fileName);
          const type = (entry.externalFileAttributes >>> 16) & 0o170000;
          if (!file || seen.has(entry.fileName) || (type !== 0 && type !== 0o100000) || (entry.externalFileAttributes & 0x10) !== 0)
            throw Error(`File ZIP ngoài allowlist, trùng hoặc không phải file thường: ${entry.fileName}`);
          const size = (await lstat(file.path)).size;
          if (entry.uncompressedSize !== size) throw Error(`File ZIP sai kích thước: ${entry.fileName}`);
          const stream = await new Promise((resolveStream, rejectStream) => zip.openReadStream(entry,
            (error, result) => error ? rejectStream(error) : resolveStream(result)));
          const actual = await hash(stream);
          if (actual.crc32 !== entry.crc32) throw Error(`File ZIP sai CRC: ${entry.fileName}`);
          const original = (await hash(createReadStream(file.path))).sha256;
          if (actual.sha256 !== original) throw Error(`File ZIP khác source: ${entry.fileName}`);
          seen.add(entry.fileName);
          zip.readEntry();
        })().catch(fail);
      });
      zip.readEntry();
    });
  } finally { zip.close(); }
}

export async function createExtensionBundle(root, name) {
  const files = await extensionLayout(root);
  const output = join(root, 'dist/downloads');
  await mkdir(output, { recursive: true });
  const path = join(output, name), temporary = `${path}.tmp`, zip = new yazl.ZipFile();
  zip.on('error', error => zip.outputStream.destroy(error));
  try {
    for (const file of files) zip.addFile(file.path, file.name, { compress: file.compress });
    zip.end();
    await pipeline(zip.outputStream, createWriteStream(temporary));
    await rename(temporary, path);
    await verifyExtensionBundle(path, root);
  } catch (error) {
    await rm(path, { force: true });
    throw error;
  } finally { await rm(temporary, { force: true }); }
}
