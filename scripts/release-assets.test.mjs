import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { downloadNames, prepareDownloads, validateTag, verifyDownloads } from './release-assets.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'inkport-release-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'dist/releases'), { recursive: true });
  await mkdir(join(root, 'apps/extension'), { recursive: true });
  await writeFile(join(root, 'package.json'), JSON.stringify({ version: '0.2.0' }));
  await writeFile(join(root, 'apps/extension/manifest.json'), JSON.stringify({ version: '0.1.3' }));
  return root;
}

test('Chặn tag sai phiên bản, prerelease và tên tag không hợp lệ', () => {
  validateTag('v0.2.0', '0.2.0');
  for (const tag of [undefined, 'v0.3.0', '0.2.0', 'v0.2.0-beta.1', 'v00.2.0', 'v0.2.0; echo test'])
    assert.throws(() => validateTag(tag, '0.2.0'));
});

test('Gộp hai bản build thành đúng ba file cố định; bỏ gói cũ và giữ nguyên byte', async t => {
  const root = await fixture(t), merged = join(root, 'merged');
  await mkdir(merged);
  await writeFile(join(root, 'dist/releases/InkPort-extension-0.1.3.zip'), 'extension');
  await writeFile(join(root, 'dist/releases/InkPort-0.1.0-win-x64-unsigned.exe'), 'old-version');
  for (const [target, arch, suffix] of [['mac', 'arm64', 'dmg'], ['win', 'x64', 'exe']]) {
    const content = `${target}-${arch}`;
    await writeFile(join(root, 'dist/releases', `InkPort-0.2.0-${target}-${arch}-unsigned.${suffix}`), content);
    const names = await prepareDownloads(root, target, arch);
    assert.equal(names.length, arch === 'arm64' ? 2 : 1);
    assert.equal(await readFile(join(root, 'dist/downloads', names[0]), 'utf8'), content);
    for (const name of names) await copyFile(join(root, 'dist/downloads', name), join(merged, name));
  }
  assert.deepEqual((await readdir(merged)).sort(), [
    'InkPort-Windows-x64.exe', 'InkPort-macOS-arm64.dmg', 'InkPort-extension.zip',
  ].sort());
  assert.equal(await readFile(join(merged, 'InkPort-extension.zip'), 'utf8'), 'extension');
  await verifyDownloads(merged);
  const sums = await readFile(join(merged, 'SHA256SUMS.txt'), 'utf8');
  for (const name of downloadNames) {
    const digest = createHash('sha256').update(await readFile(join(merged, name))).digest('hex');
    assert.ok(sums.includes(`${digest}  ${name}\n`));
  }
  await verifyDownloads(merged);
  assert.equal(await readFile(join(merged, 'SHA256SUMS.txt'), 'utf8'), sums);
});

test('Thiếu gói mới không được lấy gói cũ thay thế; input sai hoặc file rỗng bị chặn', async t => {
  const root = await fixture(t);
  await writeFile(join(root, 'dist/releases/InkPort-0.1.0-win-x64-unsigned.exe'), 'old');
  await assert.rejects(prepareDownloads(root, 'win', 'x64'), /ENOENT/);
  await assert.rejects(prepareDownloads(root, 'win', 'arm64'), /Chỉ hỗ trợ/);
  await assert.rejects(prepareDownloads(root, 'mac', 'x64'), /Chỉ hỗ trợ/);
  await assert.rejects(prepareDownloads(root, '../', 'x64'), /Chỉ hỗ trợ/);
  await writeFile(join(root, 'dist/releases/InkPort-0.2.0-win-x64-unsigned.exe'), '');
  await assert.rejects(prepareDownloads(root, 'win', 'x64'), /rỗng/);
});

test('Chặn phát hành thiếu nền tảng, có file ngoài danh sách hoặc bộ cài rỗng', async t => {
  const root = await fixture(t), output = join(root, 'dist/downloads');
  await mkdir(output);
  for (const name of downloadNames.slice(1)) await writeFile(join(output, name), 'data');
  await assert.rejects(verifyDownloads(output), /đúng 3 file/);
  await writeFile(join(output, downloadNames[0]), 'data');
  await writeFile(join(output, 'connection.json'), 'private');
  await assert.rejects(verifyDownloads(output), /đúng 3 file/);
  await rm(join(output, 'connection.json'));
  await writeFile(join(output, 'InkPort-macOS-x64.dmg'), 'legacy-intel');
  await assert.rejects(verifyDownloads(output), /đúng 3 file/);
  await rm(join(output, 'InkPort-macOS-x64.dmg'));
  await writeFile(join(output, downloadNames[0]), '');
  await assert.rejects(verifyDownloads(output), /rỗng/);
  assert.equal((await readdir(output)).includes('SHA256SUMS.txt'), false);
});
