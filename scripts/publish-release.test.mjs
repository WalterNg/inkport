import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { downloadNames } from './release-assets.mjs';
import { publishRelease } from './publish-release.mjs';

async function fixture(t, { releases = [], failUpload = false, badUpload = false, networkError = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'inkport-publish-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const name of downloadNames) await writeFile(join(directory, name), name);
  const calls = [], remote = [];
  const run = args => {
    calls.push(args);
    if (args[0] === 'api' && args[1].includes('?per_page=')) {
      if (networkError) throw Error('offline');
      return JSON.stringify([releases]);
    }
    if (args[0] === 'release' && args[1] === 'upload') {
      if (failUpload) throw Error('upload interrupted');
      for (const name of [...downloadNames, 'SHA256SUMS.txt']) {
        const bytes = readFileSync(join(directory, name)).length;
        remote.push({ name, size: bytes, state: 'uploaded' });
      }
      if (badUpload) remote.pop();
    }
    if (args[0] === 'api' && args[1].includes('/tags/'))
      return JSON.stringify({ id: 42, draft: true, assets: remote });
    return '';
  };
  return {
    directory, calls,
    async publish(overrides = {}) {
      return publishRelease({ tag: 'v0.2.0', version: '0.2.0', repository: 'WalterNg/inkport',
        notes: '.github/RELEASE_NOTES.md', directory, run, ...overrides });
    },
  };
}

const patch = calls => calls.find(args => args.includes('PATCH'));

test('Tạo draft, upload đủ file rồi mới công bố bản đầu tiên và đặt Latest', async t => {
  const f = await fixture(t);
  assert.deepEqual(await f.publish(), { tag: 'v0.2.0', latest: true });
  const createAt = f.calls.findIndex(args => args[0] === 'release' && args[1] === 'create');
  const uploadAt = f.calls.findIndex(args => args[0] === 'release' && args[1] === 'upload');
  const publishAt = f.calls.findIndex(args => args.includes('PATCH'));
  assert.ok(createAt >= 0 && uploadAt > createAt && publishAt > uploadAt);
  assert.ok(f.calls[createAt].includes('--draft'));
  assert.ok(f.calls[createAt].includes('--verify-tag'));
  assert.ok(patch(f.calls).includes('make_latest=true'));
  assert.ok(patch(f.calls).includes('prerelease=false'));
  assert.ok((await readFile(join(f.directory, 'SHA256SUMS.txt'), 'utf8')).includes('InkPort-extension.zip'));
});

test('Khôi phục draft upload dở và bỏ trạng thái prerelease', async t => {
  const f = await fixture(t, { releases: [{ tag_name: 'v0.2.0', draft: true, prerelease: true,
    assets: [{ name: downloadNames[0] }] }] });
  await f.publish();
  assert.equal(f.calls.some(args => args[1] === 'create'), false);
  assert.ok(patch(f.calls).includes('draft=false'));
  assert.ok(patch(f.calls).includes('prerelease=false'));
});

test('Release đã công khai hoặc draft chứa file ngoài danh sách không bị sửa', async t => {
  for (const release of [
    { tag_name: 'v0.2.0', draft: false, assets: [] },
    { tag_name: 'v0.2.0', draft: true, assets: [{ name: 'connection.json' }] },
  ]) {
    const f = await fixture(t, { releases: [release] });
    await assert.rejects(f.publish(), /đã public|ngoài danh sách/);
    assert.equal(f.calls.some(args => args[0] === 'release' || args.includes('PATCH')), false);
  }
});

test('Bản cũ hoàn tất muộn không hạ Latest; so sánh phiên bản theo số', async t => {
  const older = await fixture(t, { releases: [{ tag_name: 'v0.10.0', draft: false, prerelease: false }] });
  assert.equal((await older.publish()).latest, false);
  assert.ok(patch(older.calls).includes('make_latest=false'));
  const newer = await fixture(t, { releases: [
    { tag_name: 'v0.1.99', draft: false, prerelease: false },
    { tag_name: 'v1.0.0', draft: true, prerelease: false },
    { tag_name: 'v2.0.0', draft: false, prerelease: true },
  ] });
  assert.equal((await newer.publish()).latest, true);
});

test('Upload lỗi hoặc server thiếu file thì không công bố', async t => {
  for (const options of [{ failUpload: true }, { badUpload: true }]) {
    const f = await fixture(t, options);
    await assert.rejects(f.publish(), /upload interrupted|chưa công bố/);
    assert.equal(patch(f.calls), undefined);
  }
});

test('Thiếu build, tag nhánh hoặc lỗi API không dẫn tới tạo Release', async t => {
  const missing = await fixture(t);
  await rm(join(missing.directory, downloadNames[0]));
  await assert.rejects(missing.publish(), /đúng 3 file/);
  assert.equal(missing.calls.length, 0);
  const branch = await fixture(t);
  await assert.rejects(branch.publish({ tag: 'main' }), /Tag phải/);
  assert.equal(branch.calls.length, 0);
  const network = await fixture(t, { networkError: true });
  await assert.rejects(network.publish(), /offline/);
  assert.equal(network.calls.some(args => args[0] === 'release'), false);
});
