import { randomBytes, createHash } from 'node:crypto';
import { PublicError, equalSecret } from './auth.mjs';
import { createTranslationHarness } from './harness/index.mjs';
import { validateComicTranslation, serveComicTranslation, fetchComicImage } from './comic.mjs';

const extensionIdPattern = /^[a-p]{32}$/;
const hash = value => createHash('sha256').update(value).digest('hex');

export function validateTranslation(input) {
  if (input?.mode === 'comic') {
    validateComicTranslation(input);
    return;
  }
  for (const [field, limit] of [['text', 30000], ['instructions', 8000], ['model', 200]]) {
    if (typeof input?.[field] !== 'string' || !input[field].trim() || input[field].length > limit)
      throw new PublicError(`Trường ${field} bị thiếu hoặc vượt giới hạn ${limit} ký tự.`);
  }
  if (input.mode !== undefined && input.mode !== 'overlay') throw new PublicError('Chế độ dịch không hợp lệ.');
  if (input.mode === 'overlay') {
    if (!Array.isArray(input.paragraphs) || !input.paragraphs.length || input.paragraphs.length > 1000 || JSON.stringify(input.paragraphs).length > 256000) throw new PublicError('Metadata đoạn vượt giới hạn.');
    for (const [i, paragraph] of input.paragraphs.entries()) {
      if (paragraph?.id !== `p${i + 1}` || !Array.isArray(paragraph.runs) || !paragraph.runs.length || paragraph.runs.length > 256) throw new PublicError('Mã hoặc định dạng đoạn không hợp lệ.');
      for (const run of paragraph.runs) if (!run || typeof run.text !== 'string' || !run.text.length || !Array.isArray(run.marks) || ![[], ['bold'], ['italic'], ['bold','italic']].some(marks => JSON.stringify(marks) === JSON.stringify(run.marks))) throw new PublicError('Định dạng đoạn không hợp lệ.');
    }
    const normalize = value => value.replace(/\s+/gu, ' ').trim();
    const source = normalize(input.paragraphs.map(paragraph => paragraph.runs.map(run => run.text).join('')).join('\n'));
    if (source.length > 30000 || source !== normalize(input.text)) throw new PublicError('Metadata không khớp nguồn hoặc vượt giới hạn 30000 ký tự.');
  }
}

export async function serveTranslation(res, connection, input, bridgeSignal) {
  validateTranslation(input);
  const controller = new AbortController();
  const abort = () => controller.abort();
  const signal = AbortSignal.any([controller.signal, connection.sessionAbort.signal, ...(bridgeSignal ? [bridgeSignal] : [])]);
  res.once('close', abort);
  const emit = event => { if (!res.destroyed) res.write(JSON.stringify(event) + '\n'); };
  try {
    await connection.ensureSession();
    signal.throwIfAborted();
    if (input.mode === 'comic') {
      if (connection.busy || (connection.comicInFlight ?? 0) >= 2) throw new PublicError('Một yêu cầu dịch đang chạy.', 409);
    } else {
      if (connection.busy || (connection.comicInFlight ?? 0) > 0) throw new PublicError('Một yêu cầu dịch đang chạy.', 409);
    }
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' });
    res.flushHeaders();
    if (input.mode === 'comic') {
      await serveComicTranslation(connection, input, emit, signal);
    } else {
      const harness = createTranslationHarness(input);
      await harness.run(connection, emit, signal);
    }
  } catch (e) {
    if (!res.headersSent) throw e;
    emit({ type: 'error', message: e instanceof PublicError ? e.message : 'Kết nối bị gián đoạn. Bản dịch có thể chưa đầy đủ.', code: e instanceof PublicError ? e.code : '' });
  } finally { res.off('close', abort); if (res.headersSent && !res.destroyed) res.end(); }
}

// Khóa cầu nối khác OAuth token; chỉ extension đã ghép được dùng.
export class ExtensionBridge {
  constructor(connection) { this.connection = connection; this.pendingCode = null; this.paired = null; this.generation = 0; this.controller = new AbortController(); this.persistence = Promise.resolve(); this.pairingWrites = 0; }
  async init() { this.paired = await this.connection.read('extension-pair.json'); }
  enqueue(job) { const result = this.persistence.catch(() => {}).then(job); this.persistence = result; return result; }
  assertCurrent(generation) {
    if (generation !== this.generation) throw new PublicError('Khóa ghép đã bị hủy. Hãy ghép lại.', 401);
  }
  cancelActive({ forget = false } = {}) {
    const paired = this.paired, restore = this.pairingWrites > 0;
    this.generation++; this.pendingCode = null;
    this.controller.abort(); this.controller = new AbortController();
    // Chỉ khôi phục file nếu một lần ghép khác đang ghi dở lúc thoát.
    return this.enqueue(async () => {
      if (forget || (restore && !paired)) await this.connection.remove('extension-pair.json');
      else if (restore) await this.connection.save('extension-pair.json', paired);
    });
  }
  unpair() {
    this.paired = null;
    return this.cancelActive({ forget: true });
  }
  createCode() {
    this.pendingCode = { value: randomBytes(24).toString('base64url'), expiresAt: Date.now() + 10 * 60000, attempts: 0 };
    return { code: this.pendingCode.value, expiresAt: this.pendingCode.expiresAt };
  }
  checkOrigin(req, extensionId) {
    if (!extensionIdPattern.test(extensionId ?? '')) throw new PublicError('ID extension không hợp lệ.', 403);
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== `chrome-extension://${extensionId}`)
      throw new PublicError('Nguồn extension không hợp lệ.', 403);
  }
  cors(req, res, extensionId) {
    if (req.headers.origin) {
      this.checkOrigin(req, extensionId);
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
      res.setHeader('Vary', 'Origin');
    }
  }
  authorize(req) {
    const id = req.headers['x-inkport-extension-id'];
    this.checkOrigin(req, id);
    const auth = req.headers.authorization;
    const token = typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!this.paired || this.paired.extensionId !== id || !token || token.length > 256 ||
        !equalSecret(hash(token), this.paired.keyHash)) throw new PublicError('Extension chưa ghép nối hoặc khóa đã thay đổi. Hãy ghép lại trong cài đặt Inkport.', 401);
    return id;
  }
  async handle(req, res, url, { body, send }) {
    const generation = this.generation, sessionGeneration = this.connection.generation;
    const signal = AbortSignal.any([this.controller.signal, this.connection.sessionAbort.signal]);
    const paths = ['/extension/pair', '/extension/status', '/extension/models', '/extension/translate', '/extension/fetch-image'];
    if (!paths.includes(url.pathname)) throw new PublicError('Không tìm thấy chức năng extension.', 404);
    if (req.method === 'OPTIONS') {
      const id = /^chrome-extension:\/\/([a-p]{32})$/.exec(req.headers.origin ?? '')?.[1];
      this.checkOrigin(req, id);
      this.cors(req, res, id);
      res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Inkport-Extension-Id', 'Access-Control-Max-Age': '600' });
      res.end(); return;
    }
    if (req.method === 'POST' && url.pathname === '/extension/pair') {
      const input = await body(req), id = input?.extensionId;
      this.checkOrigin(req, id);
      const headerId = req.headers['x-inkport-extension-id'];
      if (headerId && headerId !== id) throw new PublicError('ID extension không khớp.', 403);
      const p = this.pendingCode;
      if (!p || p.expiresAt <= Date.now() || p.attempts >= 5 || !equalSecret(input?.code, p.value)) {
        if (p) p.attempts++;
        throw new PublicError('Mã ghép không đúng, đã dùng hoặc hết hạn. Tạo mã mới trong Inkport trên máy.', 403);
      }
      this.pendingCode = null;
      const key = randomBytes(32).toString('base64url');
      const paired = { extensionId: id, keyHash: hash(key) };
      this.pairingWrites++;
      let committedGeneration;
      try {
        await this.enqueue(async () => {
          this.assertCurrent(generation);
          await this.connection.save('extension-pair.json', paired);
          this.assertCurrent(generation);
          this.generation++; this.controller.abort(); this.controller = new AbortController();
          this.paired = paired; committedGeneration = this.generation;
        });
      } finally { this.pairingWrites--; }
      this.assertCurrent(committedGeneration);
      this.cors(req, res, id); send(res, 200, { key }); return;
    }
    const id = this.authorize(req);
    this.cors(req, res, id);
    if (req.method === 'GET' && url.pathname === '/extension/status') {
      const status = await this.connection.sessionStatus();
      if (status.retryable) throw new PublicError(status.error, 503, 'session_refresh_failed');
      this.assertCurrent(generation);
      const { connected, enabled, expired, pending, busy, error } = status;
      send(res, 200, { connected, enabled, expired, pending, busy, error }); return;
    }
    if (req.method === 'GET' && url.pathname === '/extension/models') {
      const models = await this.connection.models(); this.assertCurrent(generation);
      send(res, 200, { models }); return;
    }
    if (req.method === 'POST' && url.pathname === '/extension/translate') {
      const input = await body(req); this.assertCurrent(generation); this.connection.checkGeneration(sessionGeneration);
      await serveTranslation(res, this.connection, input, signal); return;
    }
    if (req.method === 'POST' && url.pathname === '/extension/fetch-image') {
      const input = await body(req); this.assertCurrent(generation);
      const fetched = await fetchComicImage(input, { request: this.connection.request, signal });
      this.assertCurrent(generation);
      send(res, 200, fetched); return;
    }
    throw new PublicError('Phương thức không được hỗ trợ.', 405);
  }
}
