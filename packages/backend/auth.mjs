import { randomBytes, randomUUID, createHash, createPublicKey, verify, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, chmod, rm } from 'node:fs/promises';
import { join } from 'node:path';

const ISSUER = 'https://auth.openai.com';
const RESOURCE = 'https://api.openai.com/v1';
const DIRECT = 'chatgpt.tokens.use.direct';
const SCOPES = `openid profile email offline_access resource.invoke ${DIRECT}`;
const random = () => randomBytes(32).toString('base64url');

export class PublicError extends Error {
  constructor(message, status = 400, code = '') { super(message); this.status = status; this.code = code; }
}

export function equalSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// Chỉ báo mã lỗi được phép; không đưa phản hồi OAuth hay token ra giao diện/log.
export function providerError(status, payload) {
  const raw = payload?.error?.code ?? (typeof payload?.error === 'string' ? payload.error : '');
  const code = /^[a-zA-Z0-9_]{1,100}$/.test(raw) ? raw : '';
  const hints = {
    subscription_sharing_user_not_eligible: 'Tài khoản hoặc ứng dụng chưa được phép dùng hạn mức ChatGPT.',
    subscription_sharing_usage_limit_exceeded: 'Đã chạm hạn mức ChatGPT hoặc hạn mức của Inkport. Hãy xem Usage trong ChatGPT.',
    subscription_sharing_route_not_supported: 'Đường kết nối chưa được OpenAI cho phép với tài khoản này.',
    subscription_sharing_unsupported_capability: 'Model hoặc tùy chọn chưa được hỗ trợ trên đường kết nối này.',
    invalid_grant: 'Phiên đăng nhập không còn hợp lệ. Hãy kết nối lại.',
  };
  return new PublicError(hints[code] ?? `OpenAI trả HTTP ${status}. Chưa xác nhận được quyền dùng Plus.`, status === 429 ? 429 : 502, code);
}

export async function verifyIdentity(jwt, { clientId, nonce, jwks, subject, now = Date.now() / 1000 }) {
  if (typeof jwt !== 'string' || jwt.length > 32000) throw new PublicError('Thiếu ID token hợp lệ.');
  let header, claims, parts;
  try {
    parts = jwt.split('.');
    if (parts.length !== 3) throw Error();
    header = JSON.parse(Buffer.from(parts[0], 'base64url'));
    claims = JSON.parse(Buffer.from(parts[1], 'base64url'));
  } catch { throw new PublicError('ID token không đúng định dạng.'); }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new PublicError('Chữ ký ID token chưa được hỗ trợ.');
  const key = jwks.keys?.find(k => k.kid === header.kid && k.kty === 'RSA' && (!k.use || k.use === 'sig') && (!k.alg || k.alg === 'RS256'));
  if (!key) throw new PublicError('Không tìm được khóa xác minh ID token.');
  let valid = false;
  try { valid = verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key, format: 'jwk' }), Buffer.from(parts[2], 'base64url')); } catch {}
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!valid || claims.iss !== ISSUER || !audiences.includes(clientId) ||
      (audiences.length > 1 && claims.azp !== clientId) ||
      !Number.isFinite(claims.exp) || claims.exp <= now ||
      (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > now + 30)) ||
      typeof claims.sub !== 'string' || !claims.sub || (nonce !== undefined && !equalSecret(claims.nonce, nonce)) ||
      (subject && claims.sub !== subject)) throw new PublicError('ID token không vượt qua xác minh danh tính/nonce.');
  return { subject: claims.sub, email: typeof claims.email === 'string' ? claims.email : '' };
}

export class ChatGPTConnection {
  constructor({ dataDir, redirectUri, request = fetch, profileStore }) {
    this.profileStore = profileStore; this.generation = 0; this.persistence = Promise.resolve(); this.sessionAbort = new AbortController(); this.deletionPending = false;
    this.dataDir = dataDir; this.redirectUri = redirectUri; this.request = request;
    this.profile = null; this.pending = null; this.busy = false; this.comicInFlight = 0; this.connecting = false; this.lastError = null;
    this.refreshing = null; this.refreshFailure = null; this.refreshCandidate = null;
  }
  async init() {
    await mkdir(this.dataDir, { recursive: true, mode: 0o700 });
    await chmod(this.dataDir, 0o700);
    this.host = await this.read('host.json');
    if (!this.host) { this.host = { id: `urn:uuid:${randomUUID()}` }; await this.save('host.json', this.host); }
    this.profile = await this.read('connection.json');
    this.registration = await this.read('registration.json');
  }
  async read(file) {
    if (file === 'connection.json' && this.profileStore) return this.profileStore.read();
    try { return JSON.parse(await readFile(join(this.dataDir, file), 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return null; throw new Error('Không đọc được cấu hình cục bộ; kiểm tra file trong .local.'); }
  }
  enqueue(job) {
    const result = this.persistence.catch(() => {}).then(job); this.persistence = result; return result;
  }
  checkGeneration(generation) {
    if (generation !== this.generation) throw new PublicError('Phiên đã bị hủy. Hãy đăng nhập lại.', 401, 'session_cancelled');
  }
  save(file, data, generation = this.generation) {
    return this.enqueue(async () => {
      this.checkGeneration(generation);
      if (file === 'connection.json' && this.profileStore) return this.profileStore.save(data);
      await this.writeJSON(file, data);
    });
  }
  async writeJSON(file, data) {
    const target = join(this.dataDir, file), tmp = `${target}.${randomUUID()}.tmp`;
    await writeFile(tmp, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
    try { await rename(tmp, target); await chmod(target, 0o600); }
    finally { await rm(tmp, { force: true }); }
  }
  remove(file) {
    return this.enqueue(() => file === 'connection.json' && this.profileStore ? this.profileStore.remove() : rm(join(this.dataDir, file), { force: true }));
  }
  cancel() {
    this.generation++; this.pending = null; this.sessionAbort.abort(); this.sessionAbort = new AbortController();
    this.refreshCandidate = null; this.refreshFailure = null;
  }
  async logout() {
    const previous = this.profile ? { ...this.profile, ...(this.refreshCandidate?.tokens?.refresh_token ? { refresh_token: this.refreshCandidate.tokens.refresh_token } : {}) } : null;
    this.cancel(); this.profile = null; this.lastError = null;
    this.deletionPending = true;
    try { await this.remove('connection.json'); this.deletionPending = false; }
    catch { throw new PublicError('Chưa xóa được phiên trên đĩa. Bấm Đăng xuất để thử lại trước khi đóng Inkport.', 503); }
    let revoked = false;
    if (previous) {
      try {
        const discovery = await this.json(`${ISSUER}/.well-known/openid-configuration`);
        const endpoint = new URL(discovery.revocation_endpoint);
        if (discovery.issuer !== ISSUER || endpoint.origin !== ISSUER || endpoint.username || endpoint.password || endpoint.hash)
          throw Error('Endpoint không hợp lệ');
        const response = await this.request(endpoint.href, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ client_id: previous.client_id, token: previous.refresh_token || previous.access_token,
            token_type_hint: previous.refresh_token ? 'refresh_token' : 'access_token' }) });
        revoked = response.ok;
      } catch {}
    }
    return { localCleared: true, remoteRevoked: revoked,
      message: revoked ? 'Đã đăng xuất và thu hồi phiên từ xa.' : 'Đã xóa phiên trên máy. Chưa xác nhận thu hồi từ xa; bạn có thể quản lý quyền trong ChatGPT.' };
  }
  status() {
    return { deletionPending: this.deletionPending, connected: Boolean(this.profile), enabled: this.profile?.scopes?.includes(DIRECT) ?? false,
      expired: Boolean(this.profile && this.profile.expires_at <= Date.now() + 30000),
      email: this.profile?.identity?.email ?? '', pending: Boolean(this.pending) || this.connecting, busy: this.busy,
      error: this.lastError };
  }
  async sessionStatus() {
    if (this.profile?.scopes?.includes(DIRECT)) {
      try { await this.ensureSession(); }
      catch (e) { return { ...this.status(), expired: true, retryable: e.code === 'session_refresh_failed', error: e.message }; }
    }
    return this.status();
  }
  async ensureSession() {
    if (!this.profile?.scopes?.includes(DIRECT)) return this.authorize();
    if (this.connecting) throw new PublicError('Đang hoàn tất đăng nhập. Hãy chờ kết quả.', 409);
    if (this.refreshing) await this.refreshing;
    else if (this.profile.expires_at <= Date.now() + 30000) {
      if (this.profile.refresh_invalid || !this.profile.refresh_token || !this.profile.client_id)
        throw new PublicError('Phiên đã hết hạn và không thể gia hạn. Hãy kết nối lại ChatGPT.', 401);
      if (this.refreshFailure && Date.now() < this.refreshFailure.retryAt) throw this.refreshFailure.error;
      this.refreshing = this.refreshSession();
      try { await this.refreshing; } finally { this.refreshing = null; }
    }
    return this.authorize();
  }
  async refreshSession() {
    const previous = this.profile, generation = this.generation;
    try {
      if (!this.refreshCandidate) {
        const requestedAt = Date.now();
        const tokens = await this.json(`${ISSUER}/api/accounts/oauth/token`, { method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ grant_type: 'refresh_token', client_id: previous.client_id,
            refresh_token: previous.refresh_token, resource: RESOURCE }) });
        // Giữ kết quả đã xoay token để thử lại xác minh/lưu, không dùng lại refresh token cũ.
        this.checkGeneration(generation);
        this.refreshCandidate = { tokens, requestedAt };
      }
      const { tokens, requestedAt } = this.refreshCandidate;
      if (typeof tokens.access_token !== 'string' || !tokens.access_token ||
          String(tokens.token_type).toLowerCase() !== 'bearer' || !Number.isFinite(tokens.expires_in) || tokens.expires_in <= 30 ||
          (tokens.refresh_token !== undefined && (typeof tokens.refresh_token !== 'string' || !tokens.refresh_token)) ||
          (tokens.scope !== undefined && typeof tokens.scope !== 'string'))
        throw new PublicError('Phản hồi gia hạn phiên không hợp lệ. Hãy thử lại sau.', 502);
      let identity = previous.identity;
      if (tokens.id_token !== undefined) {
        if (!previous.identity?.subject) throw new PublicError('Thiếu danh tính đã xác minh. Hãy kết nối lại ChatGPT.', 401);
        const jwks = await this.json(`${ISSUER}/.well-known/jwks.json`);
        identity = await verifyIdentity(tokens.id_token, { clientId: previous.client_id, subject: previous.identity.subject, jwks });
      }
      const profile = { ...previous, access_token: tokens.access_token,
        refresh_token: tokens.refresh_token ?? previous.refresh_token,
        id_token: tokens.id_token ?? previous.id_token, identity,
        scopes: tokens.scope === undefined ? previous.scopes : tokens.scope.split(/\s+/).filter(Boolean),
        expires_at: requestedAt + tokens.expires_in * 1000 };
      this.checkGeneration(generation);
      await this.save('connection.json', profile, generation);
      this.checkGeneration(generation);
      this.profile = profile; this.refreshFailure = null; this.refreshCandidate = null; this.lastError = null;
    } catch (e) {
      this.checkGeneration(generation);
      const invalid = e instanceof PublicError && e.code === 'invalid_grant';
      const error = new PublicError(invalid ? 'Phiên gia hạn không còn hợp lệ. Hãy kết nối lại ChatGPT.' :
        'Chưa gia hạn được phiên ChatGPT. Kiểm tra mạng rồi thử lại sau 30 giây.', invalid ? 401 : 503, invalid ? 'invalid_grant' : 'session_refresh_failed');
      if (invalid) {
        this.refreshCandidate = null;
        const profile = { ...previous, refresh_invalid: true };
        this.profile = profile;
        try { await this.save('connection.json', profile, generation); } catch {}
      }
      this.checkGeneration(generation);
      this.lastError = error.message;
      this.refreshFailure = { retryAt: Date.now() + 30000, error };
      throw error;
    }
  }
  async json(url, options = {}) {
    const response = await this.request(url, { ...options, redirect: 'error', signal: AbortSignal.any([this.sessionAbort.signal, AbortSignal.timeout(30000)]) });
    let body; try { body = await response.json(); } catch { throw new PublicError(`OpenAI trả phản hồi không đọc được (HTTP ${response.status}).`, 502); }
    if (!response.ok) throw providerError(response.status, body);
    return body;
  }
  begin() {
    if (this.busy) throw new PublicError('Đang dịch; hãy chờ xong trước khi kết nối lại.', 409);
    if (this.connecting || this.refreshing) throw new PublicError('Đang hoàn tất đăng nhập hoặc gia hạn. Hãy chờ kết quả.', 409);
    const p = { generation: this.generation, state: random(), nonce: random(), verifier: random(), created: Date.now(), clientId: this.profile?.client_id ?? this.registration?.client_id, subject: this.profile?.identity?.subject };
    this.pending = p; this.lastError = null;
    const url = new URL(`${ISSUER}/api/accounts/authorize`);
    const values = { client_id: p.clientId ?? 'dynamic_agent_client', response_type: 'code',
      redirect_uri: this.redirectUri, scope: SCOPES, resource: RESOURCE, state: p.state, nonce: p.nonce,
      ext_agent_host_id: this.host.id, code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(p.verifier).digest('base64url') };
    if (!p.clientId) values.agent_name_hint = 'Inkport';
    for (const [key, value] of Object.entries(values)) url.searchParams.set(key, value);
    return url.href;
  }
  async callback(params) {
    const p = this.pending;
    if (!p || Date.now() - p.created > 10 * 60 * 1000 || !equalSecret(params.get('state'), p.state))
      throw new PublicError('Liên kết đăng nhập đã hết hạn hoặc state không khớp. Hãy kết nối lại.');
    const generation = p.generation;
    this.pending = null; this.connecting = true;
    try {
      if (this.refreshing) await this.refreshing.catch(() => {});
      if (params.has('error')) throw new PublicError('Bạn đã hủy hoặc OpenAI chưa chấp thuận kết nối.');
      const suppliedId = params.get('client_id');
      if (p.clientId && suppliedId && suppliedId !== p.clientId) throw new PublicError('Client ID trả về không khớp kết nối đã chọn.');
      const clientId = p.clientId ?? suppliedId;
      if (!clientId || clientId === 'dynamic_agent_client' || clientId.length > 512 || !params.get('code'))
        throw new PublicError('Đăng ký chưa hoàn tất: thiếu mã đăng nhập hoặc client ID được cấp.');
      // Giữ ID được cấp ngay cả khi code exchange thất bại; không tạo client mới khi thử lại.
      this.registration = { client_id: clientId };
      await this.save('registration.json', this.registration, generation);
      this.checkGeneration(generation);
      const tokens = await this.json(`${ISSUER}/api/accounts/oauth/token`, { method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId,
          code: params.get('code'), code_verifier: p.verifier, redirect_uri: this.redirectUri, resource: RESOURCE }) });
      this.checkGeneration(generation);
      const jwks = await this.json(`${ISSUER}/.well-known/jwks.json`);
      this.checkGeneration(generation);
      const identity = await verifyIdentity(tokens.id_token, { clientId, nonce: p.nonce, jwks, subject: p.subject });
      if (typeof tokens.access_token !== 'string' || !tokens.access_token ||
          String(tokens.token_type).toLowerCase() !== 'bearer' || !Number.isFinite(tokens.expires_in) || tokens.expires_in <= 0)
        throw new PublicError('OpenAI chưa trả access token hợp lệ.');
      const profile = { client_id: clientId, identity, access_token: tokens.access_token, id_token: tokens.id_token,
        refresh_token: tokens.refresh_token, scopes: typeof tokens.scope === 'string' ? tokens.scope.split(/\s+/) : [],
        expires_at: Date.now() + tokens.expires_in * 1000 };
      this.checkGeneration(generation);
      await this.save('connection.json', profile, generation); this.checkGeneration(generation); this.profile = profile; this.refreshFailure = null; this.refreshCandidate = null; this.lastError = null;
      return this.status();
    } catch (e) { this.checkGeneration(generation); this.lastError = e instanceof PublicError ? e.message : 'Kết nối OpenAI thất bại. Hãy thử lại.'; throw e; }
    finally { this.connecting = false; }
  }
  authorize() {
    if (!this.profile?.scopes.includes(DIRECT)) throw new PublicError('Chưa được cấp quyền dùng hạn mức ChatGPT. Hãy kết nối và kiểm tra quyền.', 403);
    if (this.profile.expires_at <= Date.now() + 30000) throw new PublicError('Phiên đã hết hạn hoặc sắp hết hạn. Hãy kết nối lại.', 401);
    return { Authorization: `Bearer ${this.profile.access_token}` };
  }
  async models() {
    const generation = this.generation;
    const headers = await this.ensureSession();
    this.checkGeneration(generation);
    const data = await this.json(`${RESOURCE}/models`, { headers });
    this.checkGeneration(generation);
    const list = Array.isArray(data.models) ? data.models : [];
    return list.filter(m => m.visibility === 'list' && typeof m.slug === 'string').map(m => ({ slug: m.slug, name: m.display_name ?? m.slug }));
  }
  async translate({ text, content, instructions, model, concurrent = false, reasoning }, onEvent, signal) {
    if (concurrent) {
      if (this.busy || this.comicInFlight >= 2) throw new PublicError('Một yêu cầu dịch đang chạy.', 409);
      this.comicInFlight++;
    } else {
      if (this.busy || this.comicInFlight > 0) throw new PublicError('Một yêu cầu dịch đang chạy.', 409);
      this.busy = true;
    }
    const generation = this.generation, sessionSignal = this.sessionAbort.signal;
    signal = signal ? AbortSignal.any([signal, sessionSignal]) : sessionSignal;
    try {
      const headers = await this.ensureSession();
      this.checkGeneration(generation);
      signal?.throwIfAborted();
      const userContent = Array.isArray(content) ? content : text;
      const payload = { model, instructions, input: [{ role: 'user', content: userContent }], store: false, stream: true };
      if (reasoning) payload.reasoning = reasoning;
      const response = await this.request(`${RESOURCE}/responses`, { method: 'POST', redirect: 'error',
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(180000)]) : AbortSignal.timeout(180000), headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload) });
      if (!response.ok) { let body; try { body = await response.json(); } catch {} throw providerError(response.status, body); }
      let completed = false, translatedText = '', refusal = '';
      await readSSE(response.body, event => {
        this.checkGeneration(generation); signal.throwIfAborted();
        if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') { translatedText += event.delta; onEvent({ type: 'delta', text: event.delta }); }
        if (event.type === 'response.refusal.delta' && typeof event.delta === 'string') refusal += event.delta;
        if (event.type === 'response.completed') {
          const content = (event.response?.output ?? []).flatMap(item => item.content ?? []);
          const finalRefusal = content.filter(item => item.type === 'refusal').map(item => item.refusal ?? '').join('');
          if (refusal || finalRefusal) throw new PublicError(`Model từ chối dịch: ${(refusal || finalRefusal).slice(0, 1500)}`, 422);
          if (!translatedText) {
            translatedText = content.filter(item => item.type === 'output_text').map(item => item.text ?? '').join('');
            if (translatedText) onEvent({ type: 'delta', text: translatedText });
          }
          if (!translatedText.trim()) throw new PublicError('Model hoàn tất nhưng không trả nội dung bản dịch.', 502);
          completed = true; onEvent({ type: 'done', usage: event.response?.usage ?? null });
          return false;
        }
        if (['response.failed', 'error', 'response.incomplete'].includes(event.type))
          throw providerError(502, { error: event.error ?? event.response?.error ?? event });
      });
      if (!completed) throw new PublicError('Luồng trả lời đã dừng trước khi hoàn tất. Nội dung đang hiển thị có thể chưa đầy đủ.', 502);
    } finally { if (concurrent) this.comicInFlight = Math.max(0, this.comicInFlight - 1); else this.busy = false; }
  }
}

export async function readSSE(stream, onEvent) {
  if (!stream) throw new PublicError('Thiếu luồng kết quả từ OpenAI.', 502);
  const reader = stream.getReader(), decoder = new TextDecoder();
  let buffer = '';
  const dispatch = frame => {
    if (Buffer.byteLength(frame, 'utf8') > 2_000_000) throw new PublicError('Khung dữ liệu dịch vượt giới hạn thử nghiệm.', 502);
    const data = frame.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n');
    if (!data || data === '[DONE]') return;
    let event; try { event = JSON.parse(data); } catch { throw new PublicError('Dữ liệu luồng dịch không hợp lệ.', 502); }
    return onEvent(event);
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, '\n');
      let pos;
      while ((pos = buffer.indexOf('\n\n')) !== -1) { const keepReading = dispatch(buffer.slice(0, pos)); buffer = buffer.slice(pos + 2); if (keepReading === false) return; }
      if (Buffer.byteLength(buffer, 'utf8') > 2_000_000) throw new PublicError('Khung dữ liệu dịch vượt giới hạn thử nghiệm.', 502);
      if (done) { if (buffer.trim()) dispatch(buffer); break; }
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
