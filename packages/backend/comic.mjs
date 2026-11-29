import { PublicError } from './auth.mjs';
import { postProcessVietnamese } from './harness/index.mjs';

const DATA_IMAGE_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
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
Hãy đọc chữ bên trong từng khung được đánh số và dịch sang tiếng Việt thật NGẮN GỌN, tự nhiên, khẩu ngữ như lời thoại truyện tranh.

QUY TẮC BẮT BUỘC:
1. Chỉ đưa vào "items" những khung số thực sự chứa lời thoại, suy nghĩ hoặc hộp dẫn chuyện. BỎ QUA khung trống, nền tranh, hoặc chữ tượng thanh (SFX).
2. TUYỆT ĐỐI khớp đúng số id với nội dung nằm BÊN TRONG khung có số đó. Không đảo chéo nội dung giữa các số.
3. Không dịch chữ tượng thanh / hiệu ứng âm thanh vẽ tay ngoài bóng (SFX). Không để sót chữ Hán, kana, hangul hay tiếng Anh trong bản dịch.
4. Nếu có ngữ cảnh trang trước, giữ nhất quán tên riêng và cách xưng hô.
5. Nếu có bong bóng thoại/hộp dẫn chuyện quan trọng bị sót CHƯA được đánh số, chỉ khi đó mới thêm vào "extra" với "bbox":[y1,x1,y2,x2] (tọa độ 0..1000). Nếu không sót thì để "extra":[].

${userBlock}

ĐẦU RA DUY NHẤT MỘT JSON GỌN (không markdown, không giải thích):
{"items":[{"id":1,"kind":"dialogue","original":"chữ gốc","translation":"bản dịch ngắn"}],"extra":[]}
Trong đó "kind" là một trong: "dialogue" | "shout" | "thought" | "narration".`;
  }

  return `Bạn là biên dịch viên truyện tranh (manga, manhua, manhwa, comic) dịch sang tiếng Việt.

NHIỆM VỤ:
Phát hiện tất cả bong bóng thoại, bong bóng suy nghĩ và hộp dẫn chuyện trong ảnh, rồi dịch sang tiếng Việt NGẮN GỌN, tự nhiên, khẩu ngữ.

QUY TẮC:
1. Bỏ qua hoàn toàn chữ tượng thanh (SFX). Không để sót ngoại ngữ trong bản dịch.
2. Tọa độ "bbox": [y1, x1, y2, x2] chuẩn hóa 0..1000, khoanh sát lòng bong bóng chứa chữ.
3. "kind": "dialogue" | "shout" | "thought" | "narration".

${userBlock}

ĐẦU RA DUY NHẤT MỘT JSON GỌN (không markdown, không giải thích):
{"bubbles":[{"bbox":[y1,x1,y2,x2],"kind":"dialogue","shape":"oval","original":"chữ gốc","translation":"bản dịch ngắn","style":{"textColor":"#111111","bgColor":"#ffffff","bold":false,"italic":false,"stroke":false,"align":"center"}}]}
Nếu không có thoại, trả về: {"bubbles":[]}`;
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

export async function serveComicTranslation(connection, input, emit, signal) {
  const request = {
    model: input.model,
    instructions: buildComicInstructions(input),
    content: buildComicUserContent(input),
    concurrent: true
  };
  let rawText = '';
  let usage = null;
  await connection.translate(request, event => {
    if (event.type === 'delta' && typeof event.text === 'string') rawText += event.text;
    if (event.type === 'done') usage = event.usage ?? null;
  }, signal);
  const bubbles = parseComicBubbles(rawText, input.candidates);
  emit({
    type: 'comicBubbles',
    pageIndex: input.pageIndex ?? 0,
    sliceIndex: input.sliceIndex ?? 0,
    bubbles
  });
  emit({ type: 'done', usage });
}
