import { execFileSync } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { downloadNames, validateTag, verifyDownloads } from './release-assets.mjs';

function newerTag(candidate, tag) {
  const pattern = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
  const candidateParts = pattern.exec(candidate), parts = pattern.exec(tag);
  if (!candidateParts) return false;
  for (let index = 1; index <= 3; index++) {
    const a = BigInt(candidateParts[index]), b = BigInt(parts[index]);
    if (a !== b) return a > b;
  }
  return false;
}

export async function publishRelease({ tag, version, repository, directory, notes,
  run = args => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }) {
  validateTag(tag, version);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? '')) throw Error('Repository không hợp lệ.');
  await verifyDownloads(directory);
  const expected = [...downloadNames, 'SHA256SUMS.txt'];
  const sizes = new Map(await Promise.all(expected.map(async name => [name, (await stat(join(directory, name))).size])));
  // Kiểm tra cả khi khôi phục draft: không để thao tác publish tự tạo tag mới.
  run(['api', `repos/${repository}/git/ref/tags/${tag}`]);
  // Liệt kê qua API để lỗi xác thực/mạng không bị hiểu nhầm là chưa có Release.
  const releases = JSON.parse(run(['api', `repos/${repository}/releases?per_page=100`, '--paginate', '--slurp'])).flat();
  if (releases.some(release => release.tag_name === tag && !release.draft))
    throw Error('Release đã public; hãy tạo phiên bản mới thay vì ghi đè.');
  const latest = !releases.some(release => !release.draft && !release.prerelease && newerTag(release.tag_name, tag));
  // REST có thể dùng tag_name=untagged-* cho draft. GraphQL tra theo pending tag,
  // giống cách GitHub CLI tìm draft khi chạy `gh release view/upload`.
  const [owner, name] = repository.split('/');
  const lookup = JSON.parse(run(['api', 'graphql', '-f',
    'query=query($owner:String!,$name:String!,$tag:String!){repository(owner:$owner,name:$name){release(tagName:$tag){databaseId isDraft}}}',
    '-f', `owner=${owner}`, '-f', `name=${name}`, '-f', `tag=${tag}`]));
  if (lookup.errors?.length || !lookup.data?.repository || !Object.hasOwn(lookup.data.repository, 'release'))
    throw Error('Không đọc được pending tag của draft; chưa upload hay công bố.');
  const pending = lookup.data.repository.release;
  let draft;
  if (pending) {
    if (pending.isDraft !== true) throw Error('Release đã public; hãy tạo phiên bản mới thay vì ghi đè.');
    if (!Number.isSafeInteger(pending.databaseId) || pending.databaseId <= 0)
      throw Error('Không tìm được draft hợp lệ; chưa upload hay công bố.');
    draft = JSON.parse(run(['api', `repos/${repository}/releases/${pending.databaseId}`]));
    if (draft?.id !== pending.databaseId) throw Error('ID draft không khớp pending tag; chưa upload hay công bố.');
  } else {
    draft = JSON.parse(run(['api', '--method', 'POST', `repos/${repository}/releases`,
      '-f', `tag_name=${tag}`, '-f', `name=InkPort ${tag}`, '-F', 'draft=true',
      '-F', 'prerelease=false', '-F', `body=@${notes}`]));
  }
  if (draft?.draft !== true || !Number.isSafeInteger(draft.id) || draft.id <= 0 || !Array.isArray(draft.assets))
    throw Error('Không tìm được draft hợp lệ; chưa upload hay công bố.');
  if (draft.assets.some(asset => !expected.includes(asset.name)))
    throw Error('Draft có file ngoài danh sách. Hãy kiểm tra và gỡ file dư trước khi chạy lại.');
  run(['release', 'upload', tag, ...expected.map(name => join(directory, name)), '--repo', repository, '--clobber']);
  const uploaded = JSON.parse(run(['api', `repos/${repository}/releases/${draft.id}`]));
  if (uploaded?.draft !== true || uploaded.id !== draft.id || !Array.isArray(uploaded.assets) ||
      uploaded.assets.length !== expected.length ||
      expected.some(name => {
        const matches = uploaded.assets.filter(asset => asset.name === name);
        return matches.length !== 1 || matches[0].state !== 'uploaded' || matches[0].size !== sizes.get(name);
      })) throw Error('Draft chưa có đúng các file đã upload hoàn chỉnh; chưa công bố.');
  run(['api', '--method', 'PATCH', `repos/${repository}/releases/${uploaded.id}`,
    '-f', `tag_name=${tag}`, '-F', 'draft=false', '-F', 'prerelease=false', '-f', `make_latest=${latest}`]);
  return { tag, latest };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  try {
    const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
    console.log(await publishRelease({ tag: process.env.RELEASE_TAG, version, repository: process.env.GITHUB_REPOSITORY,
      directory: join(root, 'dist/downloads'), notes: join(root, '.github/RELEASE_NOTES.md') }));
  } catch (error) { console.error(error.stderr?.toString() || error.message); process.exitCode = 1; }
}
