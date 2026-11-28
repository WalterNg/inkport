import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { brandingFiles } from './release-files.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export async function verifyBranding() {
  for (const file of brandingFiles) {
    const source = await readFile(join(root, 'assets/branding', file.slice('assets/'.length)));
    for (const target of ['apps/desktop', 'apps/extension']) {
      assert.deepEqual(await readFile(join(root, target, file)), source, `Branding lệch nguồn: ${target}/${file}. Chạy npm run prepare:branding.`);
    }
  }
  const manifest = JSON.parse(await readFile(join(root, 'assets/branding/generated-icons.json'), 'utf8'));
  assert.equal(hash(await readFile(join(root, 'assets/branding/inkport-app-icon.png'))), manifest.source, 'Ảnh gốc đã đổi. Chạy npm run prepare:branding.');
  for (const [file, expected] of Object.entries(manifest.files)) assert.equal(hash(await readFile(join(root, file))), expected, `Icon lệch nguồn: ${file}. Chạy npm run prepare:branding.`);
}
