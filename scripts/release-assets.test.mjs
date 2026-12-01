import test from 'node:test';
import assert from 'node:assert/strict';
import { createWriteStream, rmSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm, copyFile, rename, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import yauzl from 'yauzl';
import yazl from 'yazl';
import { downloadNames, prepareDownloads, validateTag, verifyDownloads } from './release-assets.mjs';
import { verifyExtensionBundle } from './download-bundles.mjs';
import { extensionFiles } from './release-files.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'inkport-release-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'dist/releases'), { recursive: true });
  await writeFile(join(root, 'package.json'), JSON.stringify({ version: '0.2.0' }));
  for (const file of extensionFiles) {
    const path = join(root, 'apps/extension', file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, file === 'manifest.json' ? JSON.stringify({ version: '0.1.3', manifest_version: 3 }) : `fixture: ${file}`);
  }
  return root;
}

async function readZip(path) {
  const zip = await new Promise((resolve, reject) => yauzl.open(path, { lazyEntries: true },
    (error, result) => error ? reject(error) : resolve(result)));
  const files = new Map();
  await new Promise((resolve, reject) => {
    zip.on('error', reject);
    zip.on('end', resolve);
    zip.on('entry', entry => zip.openReadStream(entry, async (error, stream) => {
      if (error) { reject(error); return; }
      try {
        const chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        files.set(entry.fileName, Buffer.concat(chunks));
        zip.readEntry();
      } catch (e) { zip.close(); reject(e); }
    }));
    zip.readEntry();
  });
  return files;
}

async function writeZip(path, entries) {
  const zip = new yazl.ZipFile();
  for (const [name, bytes] of entries) zip.addBuffer(bytes, name);
  zip.end();
  await pipeline(zip.outputStream, createWriteStream(path));
}

test('Chặn tag sai phiên bản, prerelease và tên tag không hợp lệ', () => {
  validateTag('v0.2.0', '0.2.0');
  for (const tag of [undefined, 'v0.3.0', '0.2.0', 'v0.2.0-beta.1', 'v00.2.0', 'v0.2.0; echo test'])
    assert.throws(() => validateTag(tag, '0.2.0'));
});

test('Chuẩn bị đủ .exe, .dmg và InkPort-extension.zip đúng nội dung; checksum khớp', async t => {
  const root = await fixture(t), merged = join(root, 'merged');
  await mkdir(merged);
  await writeFile(join(root, 'dist/releases/InkPort-0.1.0-win-x64-unsigned.exe'), 'old-version');
  await writeFile(join(root, 'apps/extension/.env'), 'private-extra-file');

  const macContent = Buffer.from('installer-mac-arm64');
  await writeFile(join(root, 'dist/releases/InkPort-0.2.0-mac-arm64-unsigned.dmg'), macContent);
  const macNames = await prepareDownloads(root, 'mac', 'arm64');
  assert.deepEqual(macNames, ['InkPort-macOS-arm64.dmg', 'InkPort-extension.zip']);
  assert.deepEqual(await readFile(join(root, 'dist/downloads/InkPort-macOS-arm64.dmg')), macContent);
  const extFiles = await readZip(join(root, 'dist/downloads/InkPort-extension.zip'));
  assert.deepEqual([...extFiles.keys()].sort(), extensionFiles.map(file => `chrome-extension/${file}`).sort());
  for (const file of extensionFiles) assert.deepEqual(extFiles.get(`chrome-extension/${file}`), await readFile(join(root, 'apps/extension', file)));
  for (const name of macNames) await copyFile(join(root, 'dist/downloads', name), join(merged, name));

  const winContent = Buffer.from('installer-win-x64');
  await writeFile(join(root, 'dist/releases/InkPort-0.2.0-win-x64-unsigned.exe'), winContent);
  const winNames = await prepareDownloads(root, 'win', 'x64');
  assert.deepEqual(winNames, ['InkPort-Windows-x64.exe']);
  assert.deepEqual(await readFile(join(root, 'dist/downloads/InkPort-Windows-x64.exe')), winContent);
  for (const name of winNames) await copyFile(join(root, 'dist/downloads', name), join(merged, name));

  assert.deepEqual((await readdir(merged)).sort(), [...downloadNames].sort());
  await verifyDownloads(merged);
  const sums = await readFile(join(merged, 'SHA256SUMS.txt'), 'utf8');
  for (const name of downloadNames) {
    const digest = createHash('sha256').update(await readFile(join(merged, name))).digest('hex');
    assert.ok(sums.includes(`${digest}  ${name}\n`));
  }
  await verifyDownloads(merged);
  assert.equal(await readFile(join(merged, 'SHA256SUMS.txt'), 'utf8'), sums);
});

test('Bước tag và import publisher không phụ thuộc thư viện ZIP trước npm ci', async t => {
  const root = await fixture(t), scripts = join(root, 'scripts');
  await mkdir(scripts);
  for (const file of ['release-assets.mjs', 'publish-release.mjs'])
    await copyFile(new URL(`./${file}`, import.meta.url), join(scripts, file));
  const tag = spawnSync(process.execPath, [join(scripts, 'release-assets.mjs'), 'tag'],
    { encoding: 'utf8', env: { ...process.env, RELEASE_TAG: 'v0.2.0' } });
  assert.equal(tag.status, 0, tag.stderr);
  const publisher = spawnSync(process.execPath, ['--input-type=module', '-e',
    `await import(${JSON.stringify(pathToFileURL(join(scripts, 'publish-release.mjs')).href)});`], { encoding: 'utf8' });
  assert.equal(publisher.status, 0, publisher.stderr);
});

function changeCentralEntry(buffer, name, change) {
  const bytes = Buffer.from(buffer), end = bytes.lastIndexOf(Buffer.from('504b0506', 'hex'));
  let offset = bytes.readUInt32LE(end + 16);
  for (let index = 0; index < bytes.readUInt16LE(end + 10); index++) {
    assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
    const nameLength = bytes.readUInt16LE(offset + 28);
    if (bytes.subarray(offset + 46, offset + 46 + nameLength).toString() === name) {
      change(bytes, offset);
      return bytes;
    }
    offset += 46 + nameLength + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
  }
  assert.fail(`Không thấy entry ${name}`);
}

test('ZIP sai CRC hoặc đánh dấu file thành FIFO/thư mục bị chặn', async t => {
  const root = await fixture(t);
  await writeFile(join(root, 'dist/releases/InkPort-0.2.0-mac-arm64-unsigned.dmg'), 'installer');
  const [, zipName] = await prepareDownloads(root, 'mac', 'arm64');
  const original = await readFile(join(root, 'dist/downloads', zipName));
  const mutations = [
    (bytes, offset) => bytes.writeUInt32LE((bytes.readUInt32LE(offset + 16) ^ 0xffffffff) >>> 0, offset + 16),
    (bytes, offset) => bytes.writeUInt32LE((0o010644 * 65536) >>> 0, offset + 38),
    (bytes, offset) => bytes.writeUInt32LE((bytes.readUInt32LE(offset + 38) | 0x10) >>> 0, offset + 38),
  ];
  for (const [index, mutate] of mutations.entries()) {
    const path = join(root, `bad-header-${index}.zip`);
    await writeFile(path, changeCentralEntry(original, 'chrome-extension/manifest.json', mutate));
    await assert.rejects(verifyExtensionBundle(path, root), /CRC|không phải file thường/);
  }
});

test('Không đóng gói file qua thư mục nguồn symlink', async t => {
  const root = await fixture(t);
  await writeFile(join(root, 'dist/releases/InkPort-0.2.0-mac-arm64-unsigned.dmg'), 'installer');
  const assets = join(root, 'apps/extension/assets'), elsewhere = join(root, 'elsewhere');
  await rename(assets, elsewhere);
  await symlink(elsewhere, assets, 'junction');
  await assert.rejects(prepareDownloads(root, 'mac', 'arm64'), /symlink/);
});

test('Lỗi nguồn sau preflight được reject và dọn ZIP tạm, không uncaught exception', async t => {
  const root = await fixture(t), manifest = join(root, 'apps/extension/manifest.json');
  await writeFile(join(root, 'dist/releases/InkPort-0.2.0-mac-arm64-unsigned.dmg'), 'installer');
  const original = yazl.ZipFile.prototype.addFile;
  try {
    yazl.ZipFile.prototype.addFile = function(path, name, options) {
      if (path === manifest) rmSync(manifest);
      return original.call(this, path, name, options);
    };
    await assert.rejects(prepareDownloads(root, 'mac', 'arm64'), /ENOENT/);
    assert.equal((await readdir(join(root, 'dist/downloads'))).includes('InkPort-extension.zip'), false);
  } finally { yazl.ZipFile.prototype.addFile = original; }
});

test('Thiếu bộ cài mới, extension thiếu, nguồn rỗng hoặc kiến trúc sai đều bị chặn', async t => {
  const root = await fixture(t);
  await writeFile(join(root, 'dist/releases/InkPort-0.1.0-win-x64-unsigned.exe'), 'old');
  await assert.rejects(prepareDownloads(root, 'win', 'x64'), /ENOENT/);
  await assert.rejects(prepareDownloads(root, 'win', 'arm64'), /Chỉ hỗ trợ/);
  await assert.rejects(prepareDownloads(root, 'mac', 'x64'), /Chỉ hỗ trợ/);
  await assert.rejects(prepareDownloads(root, '../', 'x64'), /Chỉ hỗ trợ/);
  const installer = join(root, 'dist/releases/InkPort-0.2.0-win-x64-unsigned.exe');
  await writeFile(installer, '');
  await assert.rejects(prepareDownloads(root, 'win', 'x64'), /rỗng/);
  await writeFile(join(root, 'dist/releases/InkPort-0.2.0-mac-arm64-unsigned.dmg'), 'installer');
  await rm(join(root, 'apps/extension/manifest.json'));
  await assert.rejects(prepareDownloads(root, 'mac', 'arm64'), /ENOENT/);
});

test('ZIP thiếu file, có file lạ, trùng file hoặc sai byte không vượt kiểm tra', async t => {
  const root = await fixture(t);
  await writeFile(join(root, 'dist/releases/InkPort-0.2.0-mac-arm64-unsigned.dmg'), 'installer');
  const [, zipName] = await prepareDownloads(root, 'mac', 'arm64');
  const files = await readZip(join(root, 'dist/downloads', zipName));
  const entries = [...files];
  const variants = [
    entries.filter(([path]) => path !== 'chrome-extension/manifest.json'),
    [...entries, ['connection.json', Buffer.from('private')]],
    [...entries, entries.find(([path]) => path === 'chrome-extension/manifest.json')],
    entries.map(([path, bytes]) => [path, path === 'chrome-extension/manifest.json' ? Buffer.alloc(bytes.length, 120) : bytes]),
  ];
  for (const [index, variant] of variants.entries()) {
    const path = join(root, `invalid-${index}.zip`);
    await writeZip(path, variant);
    await assert.rejects(verifyExtensionBundle(path, root), /thiếu|allowlist|khác source/);
  }
});

test('Chặn phát hành thiếu file, có file lạ hoặc file rỗng', async t => {
  const root = await fixture(t), output = join(root, 'dist/downloads');
  await mkdir(output);
  await writeFile(join(output, downloadNames[1]), 'fixture');
  await assert.rejects(verifyDownloads(output), /đúng 3 file tải/);
  for (const name of downloadNames) await writeFile(join(output, name), 'fixture');
  await writeFile(join(output, 'InkPort-Windows-x64.zip'), 'legacy');
  await assert.rejects(verifyDownloads(output), /đúng 3 file tải/);
  await rm(join(output, 'InkPort-Windows-x64.zip'));
  await writeFile(join(output, downloadNames[0]), '');
  await assert.rejects(verifyDownloads(output), /rỗng/);
  assert.equal((await readdir(output)).includes('SHA256SUMS.txt'), false);
});
