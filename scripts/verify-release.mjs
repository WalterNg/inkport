import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { listPackage, extractFile } from '@electron/asar';
import { applicationFiles, extensionFiles } from './release-files.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const result = [];
  for (const entry of entries) { const path = join(directory, entry.name); result.push(...entry.isDirectory() ? await walk(path) : [path]); }
  return result;
}
export async function verifyArchive(archive, stage) {
  const entries = listPackage(archive).map(path=>path.replaceAll('\\','/').replace(/^\//,''));
  for (const entry of entries) {
    assert.ok(!/(^|\/)(\.local|node_modules|tests|fixtures)(\/|$)|\.test\.mjs$|session\.enc|connection\.json/.test(entry), `File không được phép: ${entry}`);
    assert.ok(applicationFiles.includes(entry) || applicationFiles.some(file=>file.startsWith(entry+'/')), `Ngoài allowlist: ${entry}`);
  }
  for (const file of applicationFiles) {
    assert.ok(entries.includes(file), `Thiếu file: ${file}`);
    // ASAR tra cứu thư mục theo path.sep của hệ điều hành, kể cả trên Windows.
    assert.deepEqual(extractFile(archive, join(...file.split('/'))), await readFile(join(stage,file)), `Gói khác source mới: ${file}`);
  }
}

export async function verifyRelease() {
  const stage = join(root,'dist/companion-app');
  const files = (await walk(stage)).map(path => relative(stage,path).replaceAll('\\','/'));
  assert.deepEqual(files.sort(), [...applicationFiles].sort());
  for (const file of applicationFiles.filter(file => file !== 'package.json')) {
    assert.deepEqual(await readFile(join(stage, file)), await readFile(join(root, file)), `Stage khác source: ${file}`);
  }
  const unpacked = join(root, 'dist/inkport-extension');
  assert.deepEqual((await walk(unpacked)).map(path => relative(unpacked, path).replaceAll('\\', '/')).sort(), [...extensionFiles].sort());
  for (const file of extensionFiles) assert.deepEqual(await readFile(join(unpacked,file)), await readFile(join(root,'apps/extension',file)), `Extension khác source: ${file}`);
  const releases = join(root,'dist/releases');
  const archives = (await walk(releases)).filter(path => path.endsWith('/app.asar') || path.endsWith('\\app.asar'));
  assert.ok(archives.length, 'Không tìm thấy app.asar đã build.');
  for (const archive of archives) {
    await verifyArchive(archive, stage);
    console.log(`Đã kiểm allowlist và không có credential/test/dependency: ${relative(root,archive)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await verifyRelease();
