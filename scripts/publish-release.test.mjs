import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { downloadNames } from './release-assets.mjs';
import { publishRelease } from './publish-release.mjs';

async function fixture(t, { releases = [], failUpload = false, badUpload = false, networkError = false,
  createdDraft = { id: 42, tag_name: 'untagged-new-draft', draft: true, assets: [] },
  uploadedOverrides = {}, failRead = false, failDiscovery = false, hideDrafts = false,
  pendingOverride, failCreate = false, missingTag = false, graphqlResponse,
  initialOverrides = {}, mutateAssets, failPublish = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'inkport-publish-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const name of downloadNames) await writeFile(join(directory, name), name);
  const calls = [], remote = [];
  let created = false, uploaded = false;
  const existing = releases.find(release => (release.pending_tag ?? release.tag_name) === 'v0.2.0');
  const run = args => {
    calls.push(args);
    if (args[0] === 'api' && args[1].includes('?per_page=')) {
      if (networkError) throw Error('offline');
      return JSON.stringify([hideDrafts ? releases.filter(release => !release.draft) : releases]);
    }
    if (args[0] === 'api' && args[1] === 'graphql') {
      assert.ok(args.includes('owner=WalterNg'));
      assert.ok(args.includes('name=inkport'));
      assert.ok(args.includes('tag=v0.2.0'));
      assert.ok(args.some(arg => arg.includes('release(tagName:$tag){databaseId isDraft}')));
      if (failDiscovery) throw Error('discovery failed');
      if (graphqlResponse !== undefined) return JSON.stringify(graphqlResponse);
      return JSON.stringify({ data: { repository: { release: pendingOverride === undefined ?
        (existing ? { databaseId: existing.id, isDraft: existing.draft } : null) : pendingOverride } } });
    }
    if (args[0] === 'api' && args[1].includes('/git/ref/tags/')) {
      if (missingTag) throw Error('tag not found');
      return JSON.stringify({ ref: 'refs/tags/v0.2.0', object: { sha: 'a'.repeat(40) } });
    }
    if (args[0] === 'api' && args.includes('POST')) {
      assert.ok(args.includes('tag_name=v0.2.0'));
      assert.ok(args.includes('draft=true'));
      assert.ok(args.includes('body=@.github/RELEASE_NOTES.md'));
      if (failCreate) throw Error('create failed');
      created = true;
      return JSON.stringify(createdDraft);
    }
    if (args[0] === 'release' && args[1] === 'upload') {
      if (failUpload) throw Error('upload interrupted');
      uploaded = true;
      for (const file of args.slice(3, args.indexOf('--repo'))) {
        remote.push({ name: basename(file), size: readFileSync(file).length, state: 'uploaded' });
      }
      if (badUpload) remote.pop();
      return '';
    }
    if (args[0] === 'api' && args[1].includes('/tags/'))
      throw Error('gh: Not Found (HTTP 404)');
    const draft = created ? createdDraft : existing;
    if (args[0] === 'api' && args[1] === `repos/WalterNg/inkport/releases/${draft?.id}`) {
      if (failRead && uploaded) throw Error('read failed');
      return JSON.stringify(uploaded ? { ...draft, assets: mutateAssets ? mutateAssets(remote) : remote, ...uploadedOverrides } :
        { ...draft, ...initialOverrides });
    }
    if (args.includes('PATCH')) {
      assert.deepEqual(args.slice(0, -2), ['api', '--method', 'PATCH', `repos/WalterNg/inkport/releases/${draft.id}`,
        '-f', 'tag_name=v0.2.0', '-F', 'draft=false', '-F', 'prerelease=false']);
      assert.equal(args.at(-2), '-f');
      assert.match(args.at(-1), /^make_latest=(true|false)$/);
      if (failPublish) throw Error('publish failed');
      return '';
    }
    throw Error(`Lệnh ngoài dự kiến: ${JSON.stringify(args)}`);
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
const expectedUpload = directory => ['release', 'upload', 'v0.2.0',
  ...[...downloadNames, 'SHA256SUMS.txt'].map(name => join(directory, name)),
  '--repo', 'WalterNg/inkport', '--clobber'];

test('Tạo draft, upload đủ file rồi mới công bố bản đầu tiên và đặt Latest', async t => {
  const f = await fixture(t);
  assert.deepEqual(await f.publish(), { tag: 'v0.2.0', latest: true });
  const createAt = f.calls.findIndex(args => args.includes('POST'));
  const uploadAt = f.calls.findIndex(args => args[0] === 'release' && args[1] === 'upload');
  const publishAt = f.calls.findIndex(args => args.includes('PATCH'));
  assert.ok(createAt >= 0 && uploadAt > createAt && publishAt > uploadAt);
  assert.ok(f.calls[createAt].includes('draft=true'));
  assert.ok(f.calls[createAt].includes('tag_name=v0.2.0'));
  assert.ok(f.calls.findIndex(args => args[1]?.includes('/git/ref/tags/')) < createAt);
  assert.equal(f.calls.filter(args => args[1]?.includes('?per_page=')).length, 1);
  assert.deepEqual(f.calls[uploadAt], expectedUpload(f.directory));
  assert.ok(patch(f.calls).includes('make_latest=true'));
  assert.ok(patch(f.calls).includes('prerelease=false'));
  assert.ok(patch(f.calls).includes('tag_name=v0.2.0'));
  assert.ok(f.calls.some(args => args[0] === 'api' && args[1] === 'repos/WalterNg/inkport/releases/42'));
  assert.equal(f.calls.some(args => args.some(arg => arg.includes('/releases/tags/'))), false);
  assert.ok((await readFile(join(f.directory, 'SHA256SUMS.txt'), 'utf8')).includes('InkPort-Windows-x64.zip'));
});

test('Khôi phục draft upload dở và bỏ trạng thái prerelease', async t => {
  const f = await fixture(t, { hideDrafts: true, releases: [{ id: 73, tag_name: 'untagged-existing-draft',
    pending_tag: 'v0.2.0', draft: true, prerelease: true, assets: [{ name: downloadNames[0] }] }] });
  await f.publish();
  assert.equal(f.calls.some(args => args.includes('POST')), false);
  assert.ok(patch(f.calls).includes('draft=false'));
  assert.ok(patch(f.calls).includes('prerelease=false'));
  assert.ok(patch(f.calls).includes('repos/WalterNg/inkport/releases/73'));
  assert.deepEqual(f.calls.find(args => args[1] === 'upload'), expectedUpload(f.directory));
});

test('Không upload nếu draft mới không tìm được hoặc có ID không hợp lệ', async t => {
  for (const createdDraft of [null, { id: '42', tag_name: 'v0.2.0', draft: true },
    { id: 0, tag_name: 'v0.2.0', draft: true }, { id: 42, tag_name: 'v0.2.0', draft: false }]) {
    const f = await fixture(t, { createdDraft });
    await assert.rejects(f.publish(), /draft hợp lệ/);
    assert.equal(f.calls.some(args => args[1] === 'upload'), false);
    assert.equal(patch(f.calls), undefined);
  }
});

test('Lỗi API khi tra pending tag không dẫn tới tạo draft, upload hay công bố', async t => {
  const f = await fixture(t, { failDiscovery: true });
  await assert.rejects(f.publish(), /discovery failed/);
  assert.equal(f.calls.some(args => args.includes('POST')), false);
  assert.equal(f.calls.some(args => args[1] === 'upload'), false);
  assert.equal(patch(f.calls), undefined);
});

test('Draft có sẵn nhưng ID không hợp lệ không được upload hay công bố', async t => {
  for (const id of [undefined, '73', 0, -1, Number.MAX_SAFE_INTEGER + 1]) {
    const f = await fixture(t, { releases: [{ id, tag_name: 'v0.2.0', draft: true, assets: [] }] });
    await assert.rejects(f.publish(), /draft hợp lệ/);
    assert.equal(f.calls.some(args => args[0] === 'release'), false);
    assert.equal(patch(f.calls), undefined);
  }
});

test('Không công bố nếu đọc lại draft lỗi hoặc sai ID, trạng thái hay danh sách file', async t => {
  for (const options of [{ failRead: true }, ...[
    { id: 99 }, { draft: false }, { assets: null },
  ].map(uploadedOverrides => ({ uploadedOverrides }))]) {
    const f = await fixture(t, options);
    await assert.rejects(f.publish(), /read failed|chưa công bố/);
    assert.equal(patch(f.calls), undefined);
  }
});

test('Release đã công khai hoặc draft chứa file ngoài danh sách không bị sửa', async t => {
  for (const release of [
    { tag_name: 'v0.2.0', draft: false, assets: [] },
    { id: 73, tag_name: 'v0.2.0', draft: true, assets: [{ name: 'connection.json' }] },
  ]) {
    const f = await fixture(t, { releases: [release] });
    await assert.rejects(f.publish(), /đã public|ngoài danh sách/);
    assert.equal(f.calls.some(args => args[0] === 'release' || args.includes('PATCH')), false);
  }
});

test('Tag chưa push hoặc tạo draft lỗi không dẫn tới upload hay công bố', async t => {
  for (const options of [{ missingTag: true }, { failCreate: true }, {
    missingTag: true, releases: [{ id: 73, pending_tag: 'v0.2.0', tag_name: 'untagged-old', draft: true, assets: [] }],
  }]) {
    const f = await fixture(t, options);
    await assert.rejects(f.publish(), /tag not found|create failed/);
    assert.equal(f.calls.some(args => args[1] === 'upload'), false);
    assert.equal(patch(f.calls), undefined);
  }
});

test('GraphQL báo lỗi, repo null hoặc thiếu release thì không tạo draft', async t => {
  for (const graphqlResponse of [{ errors: [{ message: 'denied' }] },
    { data: { repository: null } }, { data: { repository: {} } }]) {
    const f = await fixture(t, { graphqlResponse });
    await assert.rejects(f.publish(), /pending tag/);
    assert.equal(f.calls.some(args => args.includes('POST') || args[0] === 'release' || args.includes('PATCH')), false);
  }
});

test('ID draft từ REST không khớp GraphQL thì không upload', async t => {
  const f = await fixture(t, { releases: [{ id: 73, pending_tag: 'v0.2.0', tag_name: 'untagged-old', draft: true, assets: [] }],
    initialOverrides: { id: 74 } });
  await assert.rejects(f.publish(), /ID draft không khớp/);
  assert.equal(f.calls.some(args => args[0] === 'release' || args.includes('PATCH')), false);
});

test('Sai size, state, trùng tên hoặc có asset lạ sau upload thì không publish', async t => {
  for (const mutateAssets of [
    assets => assets.map((a, i) => i === 0 ? { ...a, size: a.size + 1 } : a),
    assets => assets.map((a, i) => i === 0 ? { ...a, state: 'new' } : a),
    assets => [assets[0], assets[0], ...assets.slice(2)],
    assets => assets.map((a, i) => i === 0 ? { ...a, name: 'extra.txt' } : a),
  ]) {
    const f = await fixture(t, { mutateAssets });
    await assert.rejects(f.publish(), /chưa công bố/);
    assert.equal(patch(f.calls), undefined);
  }
});

test('API công bố lỗi thì không báo thành công', async t => {
  const f = await fixture(t, { failPublish: true });
  await assert.rejects(f.publish(), /publish failed/);
  assert.equal(f.calls.filter(args => args.includes('PATCH')).length, 1);
});

test('GraphQL báo release đã công khai thì không tạo hay ghi đè', async t => {
  const f = await fixture(t, { pendingOverride: { databaseId: 73, isDraft: false } });
  await assert.rejects(f.publish(), /đã public/);
  assert.equal(f.calls.some(args => args.includes('POST') || args[0] === 'release' || args.includes('PATCH')), false);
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
  await assert.rejects(missing.publish(), /đúng 4 file tải/);
  assert.equal(missing.calls.length, 0);
  const branch = await fixture(t);
  await assert.rejects(branch.publish({ tag: 'main' }), /Tag phải/);
  assert.equal(branch.calls.length, 0);
  const network = await fixture(t, { networkError: true });
  await assert.rejects(network.publish(), /offline/);
  assert.equal(network.calls.some(args => args[0] === 'release'), false);
});
