import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { ChatGPTConnection, PublicError, equalSecret } from './auth.mjs';
import { ExtensionBridge, serveTranslation } from './extension-bridge.mjs';

const root = dirname(fileURLToPath(import.meta.url));
export async function createPrototype({ port = 1455, dataDir = join(root, '.local'), request = fetch, profileStore, companion = false } = {}) {
  const session = randomBytes(32).toString('base64url');
  const connection = new ChatGPTConnection({ dataDir, redirectUri: `http://127.0.0.1:${port}/auth/callback`, request, profileStore });
  await connection.init();
  const extension = new ExtensionBridge(connection);
  await extension.init();
  let origin;
  const send = (res, status, body, type = 'application/json; charset=utf-8') => {
    res.writeHead(status, { 'Content-Type': type }); res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  const body = async req => {
    if (!req.headers['content-type']?.startsWith('application/json')) throw new PublicError('Yêu cầu JSON.', 415);
    let size = 0; const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > ((req.url?.split('?')[0] === '/extension/translate' || req.url?.split('?')[0] === '/api/translate') ? 6000000 : 200000)) throw new PublicError('Nội dung vượt giới hạn thử nghiệm.', 413);
      chunks.push(chunk);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { throw new PublicError('JSON không hợp lệ.'); }
  };
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      if (req.headers.host !== new URL(origin).host) throw new PublicError('Host không hợp lệ.', 403);
      const url = new URL(req.url, origin);
      if (req.method === 'GET' && url.pathname === '/auth/callback') {
        try { await connection.callback(url.searchParams); }
        catch (e) { connection.lastError = e instanceof PublicError ? e.message : 'Kết nối OpenAI thất bại. Hãy kết nối lại.'; }
        if (companion) { send(res, 200, '<!doctype html><html lang="vi"><meta charset="utf-8"><title>Inkport</title><p>Đã xử lý đăng nhập. Bạn có thể đóng trang này và quay lại ứng dụng Inkport.</p></html>', 'text/html; charset=utf-8'); return; }
        res.writeHead(303, { Location: '/' }); res.end(); return;
      }
      if (url.pathname.startsWith('/extension/')) {
        await extension.handle(req, res, url, { body, send }); return;
      }
      if (companion) throw new PublicError('Không tìm thấy.', 404);
      const demoFiles = {
        '/demo/chapter': ['fixtures/chapter.html', 'text/html'],
        '/demo/chapter.css': ['fixtures/chapter.css', 'text/css'],
        '/demo/demo.js': ['fixtures/demo.js', 'text/javascript'],
        '/demo/detector.js': ['detector.js', 'text/javascript'],
        '/demo/panel.js': ['panel.js', 'text/javascript'],
        '/demo/paragraphs.js': ['paragraphs.js', 'text/javascript'],
        '/demo/overlay.js': ['overlay.js', 'text/javascript'],
        '/demo/region.js': ['region.js', 'text/javascript'],
        '/demo/content.js': ['content.js', 'text/javascript'],
      };
      const brandAsset = /^\/demo\/(assets\/(?:brand\.css|fonts\/(?:BeVietnamPro-(?:Regular|Medium|SemiBold)|ZhiMangXing-Wordmark)\.ttf|icons\/icon-(?:16|32|48|128|256)\.png))$/.exec(url.pathname);
      if (req.method === 'GET' && brandAsset) {
        const type = brandAsset[1].endsWith('.ttf') ? 'font/ttf' : brandAsset[1].endsWith('.png') ? 'image/png' : 'text/css';
        send(res, 200, await readFile(join(root, '../../apps/extension', brandAsset[1])), type); return;
      }
      if (req.method === 'GET' && demoFiles[url.pathname]) {
        const [name, type] = demoFiles[url.pathname];
        if (url.pathname === '/demo/chapter') {
          res.setHeader('Set-Cookie', `inkport_session=${session}; HttpOnly; SameSite=Strict; Path=/`);
          res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
        }
        try { send(res, 200, await readFile(join(root, '../../apps/extension', name), 'utf8'), `${type}; charset=utf-8`); }
        catch (e) { if (e.code === 'ENOENT') throw new PublicError('Trang kiểm thử chưa sẵn sàng.', 404); throw e; }
        return;
      }
      const files = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
      if (req.method === 'GET' && files[url.pathname]) {
        const [name, type] = files[url.pathname];
        if (url.pathname === '/') res.setHeader('Set-Cookie', `inkport_session=${session}; HttpOnly; SameSite=Strict; Path=/`);
        send(res, 200, await readFile(join(root, 'public', name), 'utf8'), `${type}; charset=utf-8`); return;
      }
      if (!url.pathname.startsWith('/api/')) throw new PublicError('Không tìm thấy.', 404);
      const cookie = req.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith('inkport_session='))?.slice(16);
      if (!equalSecret(cookie, session)) throw new PublicError('Hãy mở trang Inkport để bắt đầu phiên.', 403);
      if (req.method !== 'GET' && req.headers.origin !== origin) throw new PublicError('Nguồn yêu cầu không hợp lệ.', 403);
      if (req.method === 'GET' && url.pathname === '/api/status') { send(res, 200, await connection.sessionStatus()); return; }
      if (req.method === 'POST' && url.pathname === '/api/connect') {
        await body(req); send(res, 200, { url: connection.begin() }); return;
      }
      if (req.method === 'GET' && url.pathname === '/api/models') { send(res, 200, { models: await connection.models() }); return; }
      if (req.method === 'POST' && url.pathname === '/api/extension-code') {
        await body(req); send(res, 200, extension.createCode()); return;
      }
      if (req.method === 'POST' && url.pathname === '/api/translate') {
        await serveTranslation(res, connection, await body(req)); return;
      }
      throw new PublicError('Không tìm thấy chức năng.', 404);
    } catch (e) {
      if (!res.headersSent) send(res, e instanceof PublicError ? e.status : 500,
        { error: e instanceof PublicError ? e.message : 'Không thể hoàn thành thao tác. Hãy thử lại.', code: e instanceof PublicError ? e.code : '' });
      else res.end();
    }
  });
  server.requestTimeout = 200000;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  connection.redirectUri = `${origin}/auth/callback`;
  const stop = async () => {
    connection.cancel();
    const closing = new Promise(resolve => server.close(resolve));
    server.closeAllConnections();
    await Promise.all([extension.cancelActive(), closing, connection.persistence.catch(() => {})]);
  };
  return { server, connection, extension, origin, stop };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.INKPORT_PORT ?? 1455);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('INKPORT_PORT phải nằm trong 1024–65535.');
  createPrototype({ port }).then(({ origin }) => console.log(`Inkport đang chạy tại ${origin}`)).catch(e => {
    console.error(e.code === 'EADDRINUSE' ? `Cổng ${port} đang bận. Chọn INKPORT_PORT khác.` : 'Không khởi động được Inkport. Kiểm tra quyền thư mục và Node.js.');
    process.exitCode = 1;
  });
}
