import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { PublicError } from './auth.mjs';
import { postProcessVietnamese } from './harness/index.mjs';

const DATA_IMAGE_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const ALLOWED_FETCH_MIME = /^image\/(?:jpeg|jpg|png|webp|gif|avif|bmp)$/i;
const MAX_FETCH_IMAGE_BYTES = 12 * 1024 * 1024;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const VALID_KINDS = new Set(['dialogue', 'shout', 'thought', 'narration']);
const VALID_SHAPES = new Set(['oval', 'rect', 'cloud', 'jagged']);
const VALID_ORIENTATIONS = new Set(['vertical', 'horizontal']);
const VALID_ALIGNS = new Set(['center', 'left', 'right']);

export const MAX_COMIC_IMAGE_BYTES = 5_000_000;
export const MAX_COMIC_CONTEXT_CHARS = 4_000;
export const MAX_COMIC_CANDIDATES = 80;

export const DEFAULT_COMIC_PROMPT =
  'Dịch lời thoại truyện tranh sang tiếng Việt tự nhiên, súc tích, đúng khẩu ngữ nhân vật và ngắn gọn để vừa vặn trong bong bóng thoại. Giữ nhất quán tên riêng và cách xưng hô xuyên suốt các khung tranh.';

export function validateComicTranslation(input) {
  for (const [field, limit] of [['instructions', 8000], ['model', 200]]) {
    if (typeof input?.[field] !== 'string' || !input[field].trim() || input[field].length > limit) {
      throw new PublicError(`Trường ${field} bị thiếu hoặc vượt giới hạn ${limit} ký tự.`);
    }
  }
  if (typeof input?.image !== 'string' || !input.image.length || input.image.length > MAX_COMIC_IMAGE_BYTES || !DATA_IMAGE_RE.test(input.image)) {
    throw new PublicError('Ảnh truyện tranh không hợp lệ hoặc vượt giới hạn kích thước.');
  }
  if (input.context !== undefined && (typeof input.context !== 'string' || input.context.length > MAX_COMIC_CONTEXT_CHARS)) {
    throw new PublicError('Ngữ cảnh truyện tranh không hợp lệ.');
  }
  for (const key of ['pageIndex', 'sliceIndex']) {
    if (input[key] !== undefined && (!Number.isInteger(input[key]) || input[key] < 0 || input[key] > 10000)) {
      throw new PublicError(`Chỉ số ${key} không hợp lệ.`);
    }
  }
  if (input.candidates !== undefined) {
    if (!Array.isArray(input.candidates) || input.candidates.length > MAX_COMIC_CANDIDATES) {
      throw new PublicError('Danh sách khung ứng viên bong bóng không hợp lệ.');
    }
    for (const c of input.candidates) {
      if (!c || !Number.isInteger(c.id) || c.id < 1 || !Array.isArray(c.bbox) || c.bbox.length !== 4 ||
          c.bbox.some(v => !Number.isFinite(Number(v)))) {
        throw new PublicError('Tọa độ khung ứng viên bong bóng không hợp lệ.');
      }
    }
  }
}

export function buildComicInstructions(input) {
  const userBlock = `HƯỚNG DẪN RIÊNG CỦA NGƯỜI DÙNG:\n<user_instructions>\n${input.instructions.trim()}\n</user_instructions>`;
  const hasCandidates = Array.isArray(input.candidates) && input.candidates.length > 0;

  if (hasCandidates) {
    return `Bạn là biên dịch viên truyện tranh (manga, manhua, manhwa, comic) dịch sang tiếng Việt.

NHIỆM VỤ:
Ảnh truyện tranh đã được khoanh khung và đánh số sẵn các vùng bong bóng ứng viên: #1, #2, #3...
Hãy đọc chữ bên trong từng khung theo thứ tự đọc từ trên xuống dưới và dịch sang tiếng Việt thật NGẮN GỌN, tự nhiên, khẩu ngữ như lời thoại truyện tranh.

QUY TẮC BẮT BUỘC:
1. Chỉ xuất những khung số thực sự chứa lời thoại, suy nghĩ hoặc hộp dẫn chuyện. BỎ QUA khung trống, nền tranh, hoặc chữ tượng thanh (SFX).
2. TUYỆT ĐỐI khớp đúng số id với nội dung nằm BÊN TRONG khung có số đó. Không đảo chéo nội dung giữa các số.
3. Không dịch chữ tượng thanh / hiệu ứng âm thanh vẽ tay ngoài bóng (SFX). Không để sót chữ Hán, kana, hangul hay tiếng Anh trong bản dịch.
4. Nếu có ngữ cảnh trang trước, giữ nhất quán tên riêng và cách xưng hô.
5. BẮT BUỘC kiểm tra toàn bộ ảnh: nếu có BẤT KỲ bong bóng thoại, bong bóng suy nghĩ hay hộp dẫn chuyện nào KHÔNG có khung số (ví dụ bong bóng bị cắt ở mép trên/dưới ảnh, bong bóng viền mờ/không viền, hoặc bong bóng nền tối), PHẢI xuất thêm một dòng JSON dùng "bbox":[y1,x1,y2,x2] (tọa độ 0..1000). TUYỆT ĐỐI KHÔNG BỎ SÓT LỜI THOẠI NÀO.

${userBlock}

ĐỊNH DẠNG ĐẦU RA BẮT BUỘC (NDJSON — MỖI DÒNG ĐÚNG MỘT OBJECT JSON HOÀN CHỈNH, KHÔNG MARKDOWN, KHÔNG MẢNG BAO NGOÀI, KHÔNG GIẢI THÍCH):
- Với khung đã đánh số:
{"id":1,"kind":"dialogue","original":"chữ gốc","translation":"bản dịch ngắn"}
- Với bong bóng bị sót chưa có số:
{"bbox":[y1,x1,y2,x2],"kind":"dialogue","original":"chữ gốc","translation":"bản dịch ngắn"}
- Nếu ảnh không có lời thoại nào:
{"empty":true}
Trong đó "kind" là một trong: "dialogue" | "shout" | "thought" | "narration".`;
  }

  return `Bạn là biên dịch viên truyện tranh (manga, manhua, manhwa, comic) dịch sang tiếng Việt.

NHIỆM VỤ:
Phát hiện tất cả bong bóng thoại, bong bóng suy nghĩ và hộp dẫn chuyện trong ảnh theo thứ tự từ trên xuống dưới, rồi dịch sang tiếng Việt NGẮN GỌN, tự nhiên, khẩu ngữ.

QUY TẮC:
1. Bỏ qua hoàn toàn chữ tượng thanh (SFX). Không để sót ngoại ngữ trong bản dịch.
2. Tọa độ "bbox": [y1, x1, y2, x2] chuẩn hóa 0..1000, khoanh sát lòng bong bóng chứa chữ.
3. "kind": "dialogue" | "shout" | "thought" | "narration".

${userBlock}

ĐỊNH DẠNG ĐẦU RA BẮT BUỘC (NDJSON — MỖI DÒNG ĐÚNG MỘT OBJECT JSON HOÀN CHỈNH, KHÔNG MARKDOWN, KHÔNG MẢNG BAO NGOÀI):
{"bbox":[y1,x1,y2,x2],"kind":"dialogue","shape":"oval","original":"chữ gốc","translation":"bản dịch ngắn","style":{"textColor":"#111111","bgColor":"#ffffff","bold":false,"italic":false,"stroke":false,"align":"center"}}
Nếu không có thoại, xuất đúng 1 dòng: {"empty":true}`;
}

export function buildComicUserContent(input) {
  const hasCandidates = Array.isArray(input.candidates) && input.candidates.length > 0;
  const contextText = typeof input.context === 'string' && input.context.trim()
    ? `Ngữ cảnh trước (chỉ giữ xưng hô/tên riêng):\n${input.context.trim()}\n\n`
    : '';
  const prompt = hasCandidates
    ? `${contextText}Dịch các khung đã đánh số (#1..#${input.candidates.length}) chứa lời thoại/dẫn chuyện. Trả JSON theo định dạng yêu cầu.`
    : `${contextText}Phát hiện và dịch tất cả bong bóng thoại và hộp dẫn chuyện (bỏ qua SFX). Trả JSON theo định dạng yêu cầu.`;
  return [
    { type: 'input_text', text: prompt },
    { type: 'input_image', image_url: input.image, detail: 'auto' }
  ];
}

function clampCoord(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return Math.max(0, Math.min(1000, Math.round(num)));
}

function normalizeColor(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (HEX_COLOR_RE.test(trimmed)) return trimmed.toLowerCase();
  const short = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
  if (short) {
    const [r, g, b] = short[1];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

function extractJsonObject(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {}
  const first = candidate.indexOf('{');
  const last = candidate.lastIndexOf('}');
  if (first !== -1 && last > first) {
    try {
      return JSON.parse(candidate.slice(first, last + 1));
    } catch {}
  }
  return null;
}

function sanitizeBubble(item, forcedBbox = null, forcedShape = null, forcedBgColor = null) {
  if (!item || typeof item !== 'object') return null;
  const rawKind = typeof item.kind === 'string' ? item.kind.toLowerCase().trim() : 'dialogue';
  if (rawKind === 'sfx') return null;
  const kind = VALID_KINDS.has(rawKind) ? rawKind : 'dialogue';

  const rawBbox = forcedBbox || item.bbox;
  if (!Array.isArray(rawBbox) || rawBbox.length !== 4) return null;
  const coords = rawBbox.map(clampCoord);
  if (coords.some(v => v === null)) return null;
  let [y1, x1, y2, x2] = coords;
  if (y2 < y1) [y1, y2] = [y2, y1];
  if (x2 < x1) [x1, x2] = [x2, x1];
  if (y2 - y1 < 8 || x2 - x1 < 8) return null;

  const translation = postProcessVietnamese(String(item.translation ?? '')).trim();
  if (!translation) return null;
  const original = String(item.original ?? '').trim();

  const rawShape = typeof (forcedShape || item.shape) === 'string' ? String(forcedShape || item.shape).toLowerCase().trim() : '';
  const shape = VALID_SHAPES.has(rawShape)
    ? rawShape
    : (kind === 'narration' ? 'rect' : kind === 'thought' ? 'cloud' : kind === 'shout' ? 'jagged' : 'oval');
  const rawOrientation = typeof item.orientation === 'string' ? item.orientation.toLowerCase().trim() : '';
  const orientation = VALID_ORIENTATIONS.has(rawOrientation)
    ? rawOrientation
    : ((y2 - y1) > (x2 - x1) * 1.15 ? 'vertical' : 'horizontal');

  const rawStyle = item.style && typeof item.style === 'object' ? item.style : {};
  const bgColor = normalizeColor(forcedBgColor || rawStyle.bgColor, '#ffffff');
  const style = {
    textColor: normalizeColor(rawStyle.textColor, '#111111'),
    bgColor,
    bold: Boolean(rawStyle.bold) || kind === 'shout',
    italic: Boolean(rawStyle.italic) || kind === 'thought',
    stroke: Boolean(rawStyle.stroke),
    align: VALID_ALIGNS.has(rawStyle.align) ? rawStyle.align : (kind === 'narration' ? 'left' : 'center')
  };

  return {
    bbox: [y1, x1, y2, x2],
    kind,
    shape,
    orientation,
    original,
    translation,
    style
  };
}

export function parseComicBubbles(rawText, candidates = null) {
  const parsed = extractJsonObject(rawText);
  if (!parsed || typeof parsed !== 'object') {
    throw new PublicError('Model trả dữ liệu bong bóng thoại không đúng định dạng JSON.', 502);
  }

  const bubbles = [];
  if (Array.isArray(candidates) && candidates.length > 0 && Array.isArray(parsed.items)) {
    const byId = new Map(candidates.map(c => [c.id, c]));
    const usedIds = new Set();
    for (const item of parsed.items) {
      const id = Number(item?.id);
      if (!Number.isInteger(id) || usedIds.has(id)) continue;
      const cand = byId.get(id);
      if (!cand) continue;
      usedIds.add(id);
      const clean = sanitizeBubble(item, cand.bbox, cand.shape, cand.bgColor);
      if (clean) bubbles.push(clean);
    }
    if (Array.isArray(parsed.extra)) {
      for (const item of parsed.extra) {
        const clean = sanitizeBubble(item);
        if (clean) bubbles.push(clean);
      }
    }
    return bubbles;
  }

  if (!Array.isArray(parsed.bubbles)) {
    throw new PublicError('Model trả dữ liệu bong bóng thoại không đúng định dạng JSON.', 502);
  }
  for (const item of parsed.bubbles) {
    const clean = sanitizeBubble(item);
    if (clean) bubbles.push(clean);
  }
  return bubbles;
}

export function createComicStreamParser(candidates, onBubble) {
  const byId = Array.isArray(candidates) && candidates.length > 0
    ? new Map(candidates.map(c => [c.id, c]))
    : null;
  const usedIds = new Set();
  const emitted = [];
  let buffer = '';
  let fullRaw = '';
  let sawEmpty = false;

  function processLine(line) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('```')) return;
    let obj;
    try { obj = JSON.parse(trimmed); } catch { return; }
    if (!obj || typeof obj !== 'object') return;
    if (obj.empty === true) { sawEmpty = true; return; }
    // Skip legacy wrapper objects on single-line parse; finish() handles them if nothing streamed.
    if (Array.isArray(obj.items) || Array.isArray(obj.bubbles)) return;

    let clean = null;
    if (byId && obj.id !== undefined) {
      const id = Number(obj.id);
      if (Number.isInteger(id) && !usedIds.has(id) && byId.has(id)) {
        usedIds.add(id);
        const cand = byId.get(id);
        clean = sanitizeBubble(obj, cand.bbox, cand.shape, cand.bgColor);
      }
    } else if (Array.isArray(obj.bbox)) {
      clean = sanitizeBubble(obj);
    }

    if (clean) {
      emitted.push(clean);
      onBubble?.(clean);
    }
  }

  return {
    push(chunk) {
      if (typeof chunk !== 'string' || !chunk) return;
      fullRaw += chunk;
      buffer += chunk;
      let nl;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        processLine(line);
      }
    },
    finish() {
      if (buffer.trim()) {
        processLine(buffer);
        buffer = '';
      }
      // Graceful fallback if model returned a single legacy JSON object ({items:[...]} or {bubbles:[...]})
      if (!emitted.length && !sawEmpty && fullRaw.trim()) {
        const fallback = parseComicBubbles(fullRaw, candidates);
        for (const bubble of fallback) {
          emitted.push(bubble);
          onBubble?.(bubble);
        }
      }
      return emitted;
    }
  };
}

const unsupportedReasoningModels = new Set();

export async function serveComicTranslation(connection, input, emit, signal) {
  const baseRequest = {
    model: input.model,
    instructions: buildComicInstructions(input),
    content: buildComicUserContent(input),
    concurrent: true
  };
  const pageIndex = input.pageIndex ?? 0;
  const sliceIndex = input.sliceIndex ?? 0;
  const runOnce = async withLowReasoning => {
    let usage = null;
    let sawDelta = false;
    const parser = createComicStreamParser(input.candidates, bubble => {
      emit({ type: 'comicBubble', pageIndex, sliceIndex, bubble });
    });
    const req = withLowReasoning ? { ...baseRequest, reasoning: { effort: 'low' } } : baseRequest;
    try {
      await connection.translate(req, event => {
        if (event.type === 'delta' && typeof event.text === 'string') {
          sawDelta = true;
          parser.push(event.text);
        }
        if (event.type === 'done') usage = event.usage ?? null;
      }, signal);
      return { bubbles: parser.finish(), usage };
    } catch (err) {
      err._sawDelta = sawDelta;
      throw err;
    }
  };

  let result;
  const tryLow = !unsupportedReasoningModels.has(input.model);
  try {
    result = await runOnce(tryLow);
  } catch (err) {
    const canFallback = tryLow && !err?._sawDelta && !signal?.aborted && err?.name !== 'AbortError' &&
      ![401, 403, 429].includes(err?.status);
    if (!canFallback) throw err;
    unsupportedReasoningModels.add(input.model);
    result = await runOnce(false);
  }

  emit({
    type: 'comicBubbles',
    pageIndex,
    sliceIndex,
    bubbles: result.bubbles
  });
  emit({ type: 'done', usage: result.usage });
}

export function isPrivateOrReservedIp(ip) {
  const clean = String(ip || '').toLowerCase().trim();
  if (clean.startsWith('::ffff:')) return isPrivateOrReservedIp(clean.slice(7));
  const version = isIP(clean);
  if (version === 4) {
    const parts = clean.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true;
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) return true;
    if (clean.startsWith('ff')) return true;
    return false;
  }
  return true;
}

async function assertPublicHttpUrl(rawUrl, lookup = dnsLookup) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || rawUrl.length > 2048) {
    throw new PublicError('URL ảnh không hợp lệ.');
  }
  let parsed;
  try { parsed = new URL(rawUrl); } catch { throw new PublicError('URL ảnh không hợp lệ.'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new PublicError('Chỉ hỗ trợ URL ảnh HTTP(S) công khai.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.localhost') || host.endsWith('.internal')) {
    throw new PublicError('Không cho phép tải ảnh từ địa chỉ cục bộ.', 403);
  }
  if (isIP(host)) {
    if (isPrivateOrReservedIp(host)) throw new PublicError('Không cho phép tải ảnh từ địa chỉ nội bộ.', 403);
    return parsed;
  }
  let records;
  try { records = await lookup(host, { all: true }); }
  catch { throw new PublicError('Không phân giải được máy chủ ảnh.', 502); }
  if (!Array.isArray(records) || !records.length || records.some(r => isPrivateOrReservedIp(r.address))) {
    throw new PublicError('Không cho phép tải ảnh từ địa chỉ nội bộ.', 403);
  }
  return parsed;
}

export async function fetchComicImage(input, { request = fetch, lookup = dnsLookup, signal } = {}) {
  let currentUrl = await assertPublicHttpUrl(input?.url, lookup);
  let refererHeader;
  if (typeof input?.referer === 'string' && input.referer.trim()) {
    try {
      const ref = new URL(input.referer);
      if (['http:', 'https:'].includes(ref.protocol)) refererHeader = `${ref.origin}/`;
    } catch {}
  }

  const fetchSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000);
  let response;
  for (let redirects = 0; redirects < 4; redirects++) {
    const headers = {
      Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.1',
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      ...(refererHeader ? { Referer: refererHeader } : {})
    };
    response = await request(currentUrl.href, { method: 'GET', redirect: 'manual', signal: fetchSignal, headers });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location) throw new PublicError('Chuyển hướng ảnh không hợp lệ.', 502);
      currentUrl = await assertPublicHttpUrl(new URL(location, currentUrl).href, lookup);
      continue;
    }
    break;
  }

  if (!response?.ok) throw new PublicError(`Không tải được ảnh truyện (HTTP ${response?.status ?? 502}).`, 502);
  const rawType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const mime = rawType === 'image/jpg' ? 'image/jpeg' : rawType;
  if (!ALLOWED_FETCH_MIME.test(mime)) throw new PublicError('Phản hồi không phải định dạng ảnh hợp lệ.', 415);

  const chunks = [];
  let total = 0;
  if (!response.body) {
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length > MAX_FETCH_IMAGE_BYTES) throw new PublicError('Ảnh truyện vượt giới hạn 12MB.', 413);
    return { dataUrl: `data:${mime};base64,${buf.toString('base64')}`, mime, size: buf.length };
  }
  const reader = response.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_FETCH_IMAGE_BYTES) throw new PublicError('Ảnh truyện vượt giới hạn 12MB.', 413);
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const buffer = Buffer.concat(chunks, total);
  if (!buffer.length) throw new PublicError('Ảnh truyện rỗng.', 502);
  return { dataUrl: `data:${mime};base64,${buffer.toString('base64')}`, mime, size: buffer.length };
}
