import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createPackage } from '@electron/asar';
import { applicationFiles } from './release-files.mjs';
import { verifyArchive } from './verify-release.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'inkport-asar-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const stage = join(root, 'stage'), archive = join(root, 'app.asar');
  for (const file of applicationFiles) {
    const path = join(stage, file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `fixture: ${file}\n`);
  }
  return { stage, archive };
}

test('ASAR thật với đường dẫn nhiều cấp được kiểm đầy đủ trên Windows và macOS', async t => {
  const { stage, archive } = await fixture(t);
  await createPackage(stage, archive);
  await verifyArchive(archive, stage);
});

test('Gói sai byte so với stage bị chặn', async t => {
  const { stage, archive } = await fixture(t);
  await createPackage(stage, archive);
  await writeFile(join(stage, 'apps/desktop/src/main/index.mjs'), 'changed');
  await assert.rejects(verifyArchive(archive, stage), /Gói khác source mới/);
});

test('Gói chứa credential hoặc thiếu file bắt buộc không vượt kiểm tra', async t => {
  const privateFile = await fixture(t);
  await mkdir(join(privateFile.stage, '.local'));
  await writeFile(join(privateFile.stage, '.local/connection.json'), 'fake-test-token');
  await createPackage(privateFile.stage, privateFile.archive);
  await assert.rejects(verifyArchive(privateFile.archive, privateFile.stage), /không được phép/);
  const extra = await fixture(t);
  await writeFile(join(extra.stage, 'extra.txt'), 'unexpected');
  await createPackage(extra.stage, extra.archive);
  await assert.rejects(verifyArchive(extra.archive, extra.stage), /Ngoài allowlist/);
  const missing = await fixture(t);
  await rm(join(missing.stage, 'apps/desktop/src/main/index.mjs'));
  await createPackage(missing.stage, missing.archive);
  await assert.rejects(verifyArchive(missing.archive, missing.stage), /Thiếu file/);
});
