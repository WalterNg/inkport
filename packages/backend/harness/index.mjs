import { PublicError } from '../auth.mjs';

const PLAN_OPEN = '<<<PLAN>>>';
const PLAN_CLOSE = '<<<END_PLAN>>>';
const TRANS_OPEN = '<<<TRANSLATION>>>';
const TRANS_CLOSE = '<<<END_TRANSLATION>>>';
const MAX_PLAN_CHARS = 8000;

const CORE_VIETNAMESE_CRAFT = `Bạn là biên dịch viên văn học chuyên nghiệp dịch sang tiếng Việt. Mục tiêu cao nhất là tạo ra bản dịch tiếng Việt tự nhiên, giàu nhịp điệu, đọc như văn viết gốc tiếng Việt chứ không mang mùi dịch máy hay convert.

NGUYÊN TẮC HÀNH VĂN TIẾNG VIỆT (ÁP DỤNG MẶC ĐỊNH):
1. Tư duy lại câu theo ngữ pháp Việt: KHÔNG dịch đuổi từng cụm theo trật tự từ nguyên tác. Chủ động đảo vế, tách câu dài nhiều tầng hoặc nối vế gọn gàng để giữ nhịp văn mượt mà.
2. Phá định ngữ dài và khử danh từ hóa: Chuyển các cụm định ngữ rườm rà và lối danh từ hóa nặng tính hành chính/văn dịch sang động từ, tính từ trực tiếp và mệnh đề ngắn rõ nghĩa; lược bỏ hư từ, lượng từ hoặc thành phần thừa khi tiếng Việt đã tự hiểu.
3. Phân tách rõ văn kể và lời thoại: Văn kể bám sát điểm nhìn và không khí truyện; lời thoại phải dùng khẩu ngữ tự nhiên, gọn, đúng vai vế, tuổi tác và mức độ thân sơ giữa các nhân vật, tránh dùng từ sách vở hoặc dịch sát từng chữ.
4. Nhất quán xưng hô, góc nhìn và sắc thái nhân vật: Xác định rõ giới tính, vai vế và quan hệ từng nhân vật xuyên suốt chương; phân biệt rõ cách xưng hô trong hội thoại với ngôn từ miêu tả ở ngôi kể để không bị lệch sắc thái.
5. Khử lặp từ cận kề và chuẩn hóa dấu câu tiếng Việt: Tránh lặp cùng một từ, cụm từ hay khuôn câu trong hai câu liền nhau nếu không phải cố ý nhấn mạnh tu từ. Dùng dấu ba chấm chuẩn "..." (không dùng dấu sáu chấm kiểu Trung), không thêm khoảng trắng toàn giác đầu dòng.
6. Không để sót ký tự ngoại ngữ: Tuyệt đối không để sót chữ Hán, kana hay hangul trong bản dịch tiếng Việt. Mọi tên riêng, địa danh, thuật ngữ đều phải chuyển sang Hán-Việt hoặc phiên âm tiếng Việt nhất quán.
7. Trung thực và đầy đủ nội dung: Dịch đầy đủ mọi dòng có trong vùng nguồn (kể cả tiêu đề, phân cảnh, ghi chú hay thông báo trang web nếu có trong vùng chọn). Không tự ý cắt bỏ, không thêm lời dẫn hay nhận xét ngoài bản dịch.`;

const PLAN_PROTOCOL = `QUY TRÌNH DỊCH (BẮT BUỘC):
Bước 1 — Phân tích ngắn trong khối ${PLAN_OPEN} ... ${PLAN_CLOSE} (tối đa ~150 từ, viết cực ngắn gọn bằng gạch đầu dòng):
- Thể loại, bối cảnh và giọng văn chủ đạo.
- Danh sách tên riêng / thuật ngữ quan trọng kèm bản Việt hóa cố định theo dạng "Chữ gốc → Tên tiếng Việt".
- Nhân vật xuất hiện: giới tính, vai vế, quan hệ và cặp xưng hô cố định giữa ngôi kể với lời thoại.
- Các cụm khó, thành ngữ, khẩu ngữ hoặc câu dài nhiều định ngữ cần chuyển ngữ tự nhiên sang tiếng Việt.

Bước 2 — Ngay sau ${PLAN_CLOSE}, xuống dòng viết ${TRANS_OPEN} rồi xuất toàn bộ bản dịch tiếng Việt. Không bọc khối mã, không thêm lời bình sau bản dịch.`;

export function cleanSourceText(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.replace(/^[\u3000]+|[\u3000]+$/g, '').replace(/\u3000+/g, ' '))
    .join('\n');
}

export function postProcessVietnamese(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/…+/g, '...')
    .replace(/(^|\n)[\u3000]+/g, '$1')
    .replace(/\u3000+/g, ' ');
}

function normalizeInlineText(text) {
  return cleanSourceText(text);
}

export function encodeOverlaySource(paragraphs) {
  return paragraphs.map(paragraph => {
    if (paragraph.runs.length === 1) {
      return `[${paragraph.id}] ${normalizeInlineText(paragraph.runs[0].text)}`;
    }
    let spanIndex = 0;
    const body = paragraph.runs.map(run => {
      if (!run.text.trim()) return run.text;
      const idx = spanIndex++;
      return `<s${idx}>${normalizeInlineText(run.text)}</s${idx}>`;
    }).join('');
    return `[${paragraph.id}] ${body}`;
  }).join('\n\n');
}

export function buildInstructions(input) {
  const userBlock = `HƯỚNG DẪN RIÊNG CỦA NGƯỜI DÙNG (ưu tiên về văn phong, thể loại, tên riêng và xưng hô):\n<user_instructions>\n${input.instructions.trim()}\n</user_instructions>`;
  if (input.mode !== 'overlay') {
    const textProtocol = `ĐỊNH DẠNG ĐẦU RA: Giữ đúng số đoạn, thứ tự đoạn và các dòng phân cảnh của bản gốc. Trả về văn bản thuần tiếng Việt, không dùng Markdown.`;
    return `${CORE_VIETNAMESE_CRAFT}\n\n${userBlock}\n\n${PLAN_PROTOCOL}\n\n${textProtocol}`;
  }
  const hasMultiRun = input.paragraphs.some(p => p.runs.length > 1);
  const inlineRule = hasMultiRun
    ? ' Một số đoạn có thẻ <s0>...</s0>, <s1>...</s1> đánh dấu vùng in đậm/in nghiêng — hãy giữ nguyên đúng cặp thẻ <sK>...</sK> quanh phần văn bản tương ứng của đoạn đó.'
    : '';
  const overlayProtocol = `OVERLAY PROTOCOL (ưu tiên cao hơn mọi yêu cầu định dạng văn bản thuần trong hướng dẫn người dùng):
Sau ${TRANS_OPEN}, dịch lần lượt từng đoạn từ [p1] đến [p${input.paragraphs.length}] theo đúng thứ tự.
Mỗi đoạn bắt đầu trên một dòng mới với đúng thẻ [pK] rồi tới nội dung đã dịch của đoạn đó (ví dụ: [p1] Nội dung đã dịch...).
Không bỏ sót, không gộp đoạn, không tách thêm đoạn, không lặp lại thẻ [pK], không xuất JSON hay HTML.${inlineRule}`;
  return `${CORE_VIETNAMESE_CRAFT}\n\n${userBlock}\n\n${PLAN_PROTOCOL}\n\n${overlayProtocol}`;
}

function findTagCaseInsensitive(haystack, tag) {
  return haystack.toUpperCase().indexOf(tag.toUpperCase());
}

function isPrefixCaseInsensitive(prefix, target) {
  return target.toUpperCase().startsWith(prefix.toUpperCase());
}

/**
 * Strips the optional <<<PLAN>>>...<<<END_PLAN>>> block and optional <<<TRANSLATION>>> /
 * <<<END_TRANSLATION>>> wrapper tags from a streaming LLM response.
 * Gracefully falls back to streaming immediately if the model skips the plan block.
 */
export function createPlanFilter(onText, onPlan) {
  let state = 'DETECT'; // DETECT | IN_PLAN | AFTER_PLAN | STREAM
  let buffer = '';
  let tail = '';
  let stripLeadingNewline = false;

  function emitBody(chunk) {
    if (!chunk) return;
    if (stripLeadingNewline) {
      chunk = chunk.replace(/^\r?\n/, '');
      if (!chunk) return;
      stripLeadingNewline = false;
    }
    tail += chunk;
    const closeIdx = findTagCaseInsensitive(tail, TRANS_CLOSE);
    if (closeIdx !== -1) {
      const before = tail.slice(0, closeIdx);
      tail = '';
      if (before) onText(before);
      return;
    }
    // Only hold back a trailing suffix if it could be the start of <<<END_TRANSLATION>>>.
    let holdFrom = tail.length;
    const searchStart = Math.max(0, tail.length - TRANS_CLOSE.length);
    const lt = tail.indexOf('<', searchStart);
    if (lt !== -1) {
      const candidate = tail.slice(lt);
      if (isPrefixCaseInsensitive(candidate, TRANS_CLOSE)) holdFrom = lt;
    }
    if (holdFrom > 0) {
      const safe = tail.slice(0, holdFrom);
      tail = tail.slice(holdFrom);
      onText(safe);
    }
  }

  function processAfterPlan() {
    const trimmed = buffer.replace(/^\s+/, '');
    if (!trimmed) return;
    if (trimmed.length < TRANS_OPEN.length && isPrefixCaseInsensitive(trimmed, TRANS_OPEN)) return;
    if (trimmed.toUpperCase().startsWith(TRANS_OPEN.toUpperCase())) {
      const rest = trimmed.slice(TRANS_OPEN.length);
      buffer = '';
      state = 'STREAM';
      stripLeadingNewline = true;
      emitBody(rest);
      return;
    }
    const rest = trimmed;
    buffer = '';
    state = 'STREAM';
    emitBody(rest);
  }

  function push(chunk) {
    if (!chunk) return;
    if (state === 'STREAM') {
      emitBody(chunk);
      return;
    }
    buffer += chunk;

    if (state === 'DETECT') {
      const trimmed = buffer.replace(/^\s+/, '');
      if (!trimmed) return;
      if (trimmed.length < PLAN_OPEN.length && isPrefixCaseInsensitive(trimmed, PLAN_OPEN)) return;
      if (trimmed.toUpperCase().startsWith(PLAN_OPEN.toUpperCase())) {
        buffer = trimmed.slice(PLAN_OPEN.length);
        state = 'IN_PLAN';
      } else if (trimmed.length < TRANS_OPEN.length && isPrefixCaseInsensitive(trimmed, TRANS_OPEN)) {
        return;
      } else if (trimmed.toUpperCase().startsWith(TRANS_OPEN.toUpperCase())) {
        const rest = trimmed.slice(TRANS_OPEN.length);
        buffer = '';
        state = 'STREAM';
        stripLeadingNewline = true;
        emitBody(rest);
        return;
      } else {
        // Model skipped <<<PLAN>>> and jumped straight to translation.
        const passthrough = buffer;
        buffer = '';
        state = 'STREAM';
        emitBody(passthrough);
        return;
      }
    }

    if (state === 'IN_PLAN') {
      const closeIdx = findTagCaseInsensitive(buffer, PLAN_CLOSE);
      if (closeIdx !== -1) {
        onPlan?.(buffer.slice(0, closeIdx).trim());
        buffer = buffer.slice(closeIdx + PLAN_CLOSE.length);
        state = 'AFTER_PLAN';
        processAfterPlan();
        return;
      }
      const transIdx = findTagCaseInsensitive(buffer, TRANS_OPEN);
      if (transIdx !== -1) {
        onPlan?.(buffer.slice(0, transIdx).trim());
        buffer = buffer.slice(transIdx + TRANS_OPEN.length);
        state = 'STREAM';
        stripLeadingNewline = true;
        emitBody(buffer);
        buffer = '';
        return;
      }
      if (buffer.length > MAX_PLAN_CHARS) {
        // Safety valve: prevent unbounded buffering if model omitted closing tag.
        const fallback = buffer;
        buffer = '';
        state = 'STREAM';
        emitBody(fallback);
      }
      return;
    }

    if (state === 'AFTER_PLAN') {
      processAfterPlan();
    }
  }

  function finish() {
    if (state === 'DETECT' || state === 'AFTER_PLAN') {
      const remaining = buffer.replace(/^\s+/, '');
      buffer = '';
      if (remaining) {
        const cleaned = remaining.toUpperCase().startsWith(TRANS_OPEN.toUpperCase())
          ? remaining.slice(TRANS_OPEN.length).replace(/^\r?\n/, '')
          : remaining;
        emitBody(cleaned);
      }
    } else if (state === 'IN_PLAN') {
      // Model never closed <<<END_PLAN>>>; check if <<<TRANSLATION>>> exists, else flush gracefully.
      const transIdx = findTagCaseInsensitive(buffer, TRANS_OPEN);
      const remaining = transIdx !== -1
        ? buffer.slice(transIdx + TRANS_OPEN.length).replace(/^\r?\n/, '')
        : buffer.trim();
      buffer = '';
      if (remaining) emitBody(remaining);
    }
    if (tail) {
      const closeIdx = findTagCaseInsensitive(tail, TRANS_CLOSE);
      const finalChunk = closeIdx !== -1 ? tail.slice(0, closeIdx) : tail;
      tail = '';
      if (finalChunk) onText(finalChunk);
    }
  }

  return { push, finish };
}

/**
 * Streaming Vietnamese punctuation & whitespace normalizer for Text mode.
 * Holds back trailing '…' or '\n' / '\r' boundaries so split sequences across chunks normalize cleanly.
 */
export function createTextPostProcessor(onDelta) {
  let pending = '';
  let atLineStart = true;

  function flushSafe(isFinal) {
    if (!pending) return;
    let processable = pending;
    let keep = '';
    if (!isFinal) {
      // Hold back trailing ellipsis, CR, or leading ideographic spaces at a fresh line start.
      const holdMatch = /(?:\r|…+|\n[\u3000]*)$/.exec(pending);
      if (holdMatch) {
        processable = pending.slice(0, holdMatch.index);
        keep = pending.slice(holdMatch.index);
      } else if (atLineStart && /^[\u3000]+$/.test(pending)) {
        return;
      }
    }
    pending = keep;
    if (!processable) return;

    let out = processable.replace(/\r\n?/g, '\n').replace(/…+/g, '...');
    if (atLineStart) out = out.replace(/^[\u3000]+/, '');
    out = out.replace(/\n[\u3000]+/g, '\n').replace(/\u3000+/g, ' ');
    if (out) {
      atLineStart = out.endsWith('\n');
      onDelta(out);
    }
  }

  return {
    push(chunk) {
      if (!chunk) return;
      pending += chunk;
      flushSafe(false);
    },
    finish() {
      flushSafe(true);
    }
  };
}

function alignNewlines(translated, sourceText) {
  const expectedBreaks = sourceText.match(/\n+/g) || [];
  const normalized = translated.replace(/\r\n?/g, '\n').trim();
  if (expectedBreaks.length === 0) {
    return normalized.replace(/\n+/g, ' ').replace(/ {2,}/g, ' ').trim();
  }
  let parts = normalized.split(/\n+/).map(p => p.trim()).filter(Boolean);
  if (!parts.length) return normalized;
  const needed = expectedBreaks.length + 1;
  while (parts.length > needed) {
    const tail = parts.pop();
    parts[parts.length - 1] = `${parts[parts.length - 1]} ${tail}`;
  }
  while (parts.length < needed) {
    // Split the longest part near its midpoint at a natural boundary.
    let longestIdx = 0;
    for (let i = 1; i < parts.length; i++) if (parts[i].length > parts[longestIdx].length) longestIdx = i;
    const text = parts[longestIdx];
    if (text.length < 2) {
      parts.splice(longestIdx + 1, 0, text);
      continue;
    }
    const mid = Math.floor(text.length / 2);
    let splitAt = text.lastIndexOf(' ', mid);
    if (splitAt <= 0) splitAt = text.indexOf(' ', mid);
    if (splitAt <= 0 || splitAt >= text.length - 1) splitAt = mid;
    const left = text.slice(0, splitAt).trim() || text.slice(0, mid);
    const right = text.slice(splitAt).trim() || text.slice(mid);
    parts.splice(longestIdx, 1, left, right);
  }
  let result = parts[0];
  for (let i = 0; i < expectedBreaks.length; i++) {
    result += expectedBreaks[i] + parts[i + 1];
  }
  return result;
}

function distributeAcrossRuns(text, nonEmptyRuns) {
  const clean = text.replace(/<\/?s\d+>/gi, '').trim();
  const count = nonEmptyRuns.length;
  if (count === 1) return [clean];
  const weights = nonEmptyRuns.map(r => Math.max(1, r.text.trim().length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const slices = [];
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    if (i === count - 1) {
      slices.push(clean.slice(cursor).trim() || clean.slice(Math.max(0, cursor - 1)).trim() || '.');
      break;
    }
    const remainingRuns = count - i - 1;
    const target = cursor + Math.max(1, Math.round((clean.length * weights[i]) / totalWeight));
    const maxPos = Math.max(cursor + 1, clean.length - remainingRuns);
    let cut = Math.min(target, maxPos);
    // Prefer splitting at a nearby space so words aren't cut in half.
    const spaceAfter = clean.indexOf(' ', cut);
    const spaceBefore = clean.lastIndexOf(' ', cut);
    if (spaceAfter !== -1 && spaceAfter <= maxPos && spaceAfter - cut <= 12) cut = spaceAfter;
    else if (spaceBefore > cursor && cut - spaceBefore <= 12) cut = spaceBefore;
    const piece = clean.slice(cursor, cut).trim();
    if (!piece) {
      slices.push(clean.slice(cursor, cursor + 1) || '.');
      cursor = Math.min(clean.length, cursor + 1);
    } else {
      slices.push(piece);
      cursor = cut;
      while (cursor < clean.length && clean[cursor] === ' ') cursor++;
    }
  }
  return slices;
}

function restoreLeadingIndent(translated, sourceText) {
  const indent = /^[\u3000]+/.exec(sourceText)?.[0] ?? '';
  if (!indent || translated.startsWith(indent)) return translated;
  return `${indent}${translated}`;
}

function mapParagraphRuns(sourceParagraph, rawBody) {
  const postProcessed = postProcessVietnamese(rawBody).trim();
  if (sourceParagraph.runs.length === 1) {
    const srcRun = sourceParagraph.runs[0];
    if (!srcRun.text.trim()) return [{ text: srcRun.text, marks: [...srcRun.marks] }];
    const aligned = alignNewlines(postProcessed, srcRun.text);
    const finalText = restoreLeadingIndent(aligned || postProcessed || srcRun.text, srcRun.text);
    return [{ text: finalText, marks: [...srcRun.marks] }];
  }

  const nonEmptyIndices = [];
  for (let i = 0; i < sourceParagraph.runs.length; i++) {
    if (sourceParagraph.runs[i].text.trim()) nonEmptyIndices.push(i);
  }

  // Try extracting <s0>...</s0>, <s1>...</s1>, ...
  const extracted = [];
  let allMatched = true;
  for (let k = 0; k < nonEmptyIndices.length; k++) {
    const match = new RegExp(`<s${k}>([\\s\\S]*?)<\\/s${k}>`, 'i').exec(postProcessed);
    if (!match || !match[1].trim()) {
      allMatched = false;
      break;
    }
    extracted.push(match[1]);
  }

  const pieces = allMatched
    ? extracted
    : distributeAcrossRuns(postProcessed, nonEmptyIndices.map(idx => sourceParagraph.runs[idx]));

  let pieceCursor = 0;
  return sourceParagraph.runs.map(srcRun => {
    if (!srcRun.text.trim()) return { text: srcRun.text, marks: [...srcRun.marks] };
    const rawPiece = pieces[pieceCursor++] ?? '';
    const aligned = alignNewlines(rawPiece, srcRun.text);
    // Preserve leading/trailing single space or full-width indent from source run for overlay alignment.
    const leadIndent = /^[\u3000]+/.exec(srcRun.text)?.[0] ?? '';
    const leadSpace = !leadIndent && /^[ ]/.test(srcRun.text) && !/^[ ]/.test(aligned) ? ' ' : '';
    const trailSpace = /[ ]$/.test(srcRun.text) && !/[ ]$/.test(aligned) ? ' ' : '';
    const core = aligned || srcRun.text.trim();
    const finalText = `${leadIndent && !core.startsWith(leadIndent) ? leadIndent : ''}${leadSpace}${core}${trailSpace}`;
    return { text: finalText, marks: [...srcRun.marks] };
  });
}

const HEADER_RE = /^\s*(?:\[|【)p(\d+)(?:\]|】)\s*:?\s*(.*)$/i;

/**
 * Parses streaming [p1] ... [p2] ... output and emits NDJSON lines compatible with
 * apps/extension/paragraphs.js ({"id":"p1","runs":[...]}\n).
 */
export function createOverlayStreamParser(expectedParagraphs, onRecordLine) {
  let lineBuffer = '';
  let currentId = null;
  let currentLines = [];
  let emittedCount = 0;
  let sawAnyHeader = false;
  let fallbackLines = [];

  function emitCurrent() {
    if (currentId === null) return;
    const expected = expectedParagraphs[emittedCount];
    if (!expected || currentId !== expected.id) {
      throw new PublicError('Cấu trúc bản dịch không khớp thứ tự đoạn gốc.', 502);
    }
    const rawBody = currentLines.join('\n').trim();
    if (!rawBody) {
      throw new PublicError(`Đoạn ${currentId} bị rỗng trong bản dịch.`, 502);
    }
    const runs = mapParagraphRuns(expected, rawBody);
    emittedCount++;
    currentId = null;
    currentLines = [];
    onRecordLine(JSON.stringify({ id: expected.id, runs }) + '\n');
  }

  function handleLine(rawLine) {
    const trimmed = rawLine.trim();
    if (/^```/.test(trimmed)) return; // Ignore accidental markdown code fences.
    const match = HEADER_RE.exec(rawLine);
    if (match) {
      sawAnyHeader = true;
      emitCurrent();
      currentId = `p${Number(match[1])}`;
      currentLines = match[2] ? [match[2]] : [];
      return;
    }
    if (currentId !== null) {
      currentLines.push(rawLine);
    } else if (trimmed) {
      fallbackLines.push(rawLine);
    }
  }

  function push(chunk) {
    if (!chunk) return;
    lineBuffer += chunk.replace(/\r\n?/g, '\n');
    let nl;
    while ((nl = lineBuffer.indexOf('\n')) !== -1) {
      const line = lineBuffer.slice(0, nl);
      lineBuffer = lineBuffer.slice(nl + 1);
      handleLine(line);
    }
  }

  function finish() {
    if (lineBuffer) {
      handleLine(lineBuffer);
      lineBuffer = '';
    }
    emitCurrent();
    if (!sawAnyHeader && emittedCount === 0 && fallbackLines.length > 0) {
      // Graceful fallback if the model ignored [pK] markers completely: split by paragraphs.
      const blocks = fallbackLines.join('\n').split(/\n\s*\n+/).map(b => b.trim()).filter(Boolean);
      const candidates = blocks.length === expectedParagraphs.length
        ? blocks
        : fallbackLines.map(l => l.trim()).filter(Boolean);
      if (candidates.length === expectedParagraphs.length) {
        for (let i = 0; i < expectedParagraphs.length; i++) {
          const expected = expectedParagraphs[i];
          const runs = mapParagraphRuns(expected, candidates[i]);
          emittedCount++;
          onRecordLine(JSON.stringify({ id: expected.id, runs }) + '\n');
        }
      }
    }
    if (emittedCount !== expectedParagraphs.length) {
      throw new PublicError('Cấu trúc bản dịch chưa đủ số đoạn gốc.', 502);
    }
  }

  return { push, finish };
}

const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const MAX_REPAIR_ITEMS = 25;

export function countCJK(text) {
  return (String(text ?? '').match(CJK_CHAR_RE) || []).length;
}

export function hasUntranslatedCJK(text) {
  return countCJK(text) > 0;
}

function isLikelyCJKLeak(sourceText, translatedText) {
  if (!hasUntranslatedCJK(sourceText)) return false;
  const cjk = countCJK(translatedText);
  if (cjk === 0) return false;
  const nonSpace = String(translatedText ?? '').replace(/\s+/g, '').length;
  if (!nonSpace) return false;
  // If output is predominantly CJK (>= 35%), user likely requested CJK output intentionally.
  return cjk / nonSpace < 0.35;
}

function parseTaggedMap(rawText) {
  const map = new Map();
  let currentKey = null;
  let lines = [];
  const flush = () => {
    if (currentKey !== null) {
      const body = lines.join('\n').trim();
      if (body) map.set(currentKey, body);
    }
    currentKey = null;
    lines = [];
  };
  for (const rawLine of String(rawText ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*```/.test(rawLine)) continue;
    const match = HEADER_RE.exec(rawLine);
    if (match) {
      flush();
      currentKey = `p${Number(match[1])}`;
      lines = match[2] ? [match[2]] : [];
    } else if (currentKey !== null) {
      lines.push(rawLine);
    }
  }
  flush();
  return map;
}

export function createTranslationHarness(input) {
  const instructions = buildInstructions(input);
  const text = input.mode === 'overlay'
    ? encodeOverlaySource(input.paragraphs)
    : cleanSourceText(input.text);
  const request = { ...input, instructions, text };

  let emittedAny = false;
  let pipeline;
  let capturedPlan = '';
  let deferredDone = null;
  let fullText = '';
  const emittedOverlay = new Map();

  function createPipeline(emit) {
    if (input.mode === 'overlay') {
      const overlayParser = createOverlayStreamParser(input.paragraphs, ndjsonLine => {
        emittedAny = true;
        try {
          const parsed = JSON.parse(ndjsonLine);
          emittedOverlay.set(parsed.id, parsed);
        } catch {}
        emit({ type: 'delta', text: ndjsonLine });
      });
      return {
        planFilter: createPlanFilter(chunk => overlayParser.push(chunk), plan => { capturedPlan = plan; }),
        finish() {
          this.planFilter.finish();
          overlayParser.finish();
        }
      };
    }
    const post = createTextPostProcessor(cleanChunk => {
      emittedAny = true;
      fullText += cleanChunk;
      emit({ type: 'delta', text: cleanChunk });
    });
    return {
      planFilter: createPlanFilter(chunk => post.push(chunk), plan => { capturedPlan = plan; }),
      finish() {
        this.planFilter.finish();
        post.finish();
      }
    };
  }

  function handleEvent(event, emit, { deferDone = false } = {}) {
    if (!pipeline) pipeline = createPipeline(emit);
    if (event.type === 'delta') {
      pipeline.planFilter.push(String(event.text ?? ''));
      return;
    }
    if (event.type === 'done') {
      pipeline.finish();
      if (!emittedAny) {
        throw new PublicError('Model hoàn tất nhưng không trả nội dung bản dịch.', 502);
      }
      if (deferDone) {
        deferredDone = event;
        return;
      }
      emit(event);
      return;
    }
    emit(event);
  }

  function buildRepairRequest() {
    const planContext = capturedPlan
      ? `BẢNG PHÂN TÍCH & TÊN RIÊNG ĐÃ CHỐT:\n${capturedPlan.slice(0, 1500)}\n\n`
      : '';
    const baseRepairInstructions = `Bạn là biên tập viên soát lỗi dịch thuật tiếng Việt. Nhiệm vụ DUY NHẤT: sửa các đoạn dưới đây bị sót ký tự chữ Hán/CJK chưa dịch sang tiếng Việt.
QUY TẮC:
- Chuyển toàn bộ ký tự ngoại ngữ/chữ Hán còn sót sang Hán-Việt hoặc phiên âm tiếng Việt tự nhiên, nhất quán với bảng tên riêng đã chốt.
- Giữ nguyên giọng văn, nghĩa câu và cấu trúc phần tiếng Việt đã dịch tốt; không viết lại thừa thãi.
- Tuyệt đối KHÔNG để sót bất kỳ chữ Hán/kana/hangul nào trong kết quả.
- Trả về ĐÚNG các thẻ [pK] tương ứng theo thứ tự, mỗi đoạn trên một dòng bắt đầu bằng [pK], không thêm lời giải thích, không bọc khối mã.`;

    if (input.mode === 'overlay') {
      const combinedTranslated = [...emittedOverlay.values()]
        .map(r => r.runs.map(run => run.text).join('')).join('\n');
      if (!isLikelyCJKLeak(input.text, combinedTranslated)) return null;

      const dirty = [];
      for (const srcPara of input.paragraphs) {
        const rec = emittedOverlay.get(srcPara.id);
        if (!rec) continue;
        const recText = rec.runs.map(r => r.text).join('');
        const srcText = srcPara.runs.map(r => r.text).join('');
        if (hasUntranslatedCJK(recText) && hasUntranslatedCJK(srcText)) {
          dirty.push({ srcPara, rec, recText, srcText });
          if (dirty.length >= MAX_REPAIR_ITEMS) break;
        }
      }
      if (!dirty.length) return null;

      const hasMultiRun = dirty.some(item => item.srcPara.runs.length > 1);
      const multiRule = hasMultiRun
        ? '\n- Với đoạn có thẻ <s0>...</s0>, <s1>...</s1>, giữ đúng cặp thẻ quanh phần văn bản tương ứng.'
        : '';
      const payload = dirty.map(({ srcPara, rec }) => {
        const encodedSrc = encodeOverlaySource([srcPara]).replace(/^\[p\d+\]\s*/, '');
        const encodedCur = rec.runs.length === 1
          ? cleanSourceText(rec.runs[0].text)
          : encodeOverlaySource([rec]).replace(/^\[p\d+\]\s*/, '');
        return `[${srcPara.id}]\nGốc: ${encodedSrc}\nBản dịch bị sót chữ: ${encodedCur}`;
      }).join('\n\n');

      return {
        kind: 'overlay',
        dirty,
        request: {
          model: input.model,
          instructions: `${planContext}${baseRepairInstructions}${multiRule}`,
          text: payload
        }
      };
    }

    if (!isLikelyCJKLeak(input.text, fullText)) return null;
    const lines = fullText.split('\n');
    const dirtyLines = [];
    for (let i = 0; i < lines.length; i++) {
      if (hasUntranslatedCJK(lines[i])) {
        dirtyLines.push({ index: i, tag: `p${dirtyLines.length + 1}`, text: lines[i] });
        if (dirtyLines.length >= MAX_REPAIR_ITEMS) break;
      }
    }
    if (!dirtyLines.length) return null;

    const payload = dirtyLines.map(item => `[${item.tag}] ${item.text}`).join('\n\n');
    return {
      kind: 'text',
      lines,
      dirtyLines,
      request: {
        model: input.model,
        instructions: `${planContext}${baseRepairInstructions}`,
        text: payload
      }
    };
  }

  function applyRepairOutput(repair, rawRepairText, emit) {
    const repairedMap = parseTaggedMap(rawRepairText);
    if (!repairedMap.size) return false;

    if (repair.kind === 'overlay') {
      let patchedAny = false;
      for (const { srcPara, recText } of repair.dirty) {
        const fixedRaw = repairedMap.get(srcPara.id);
        if (!fixedRaw) continue;
        const runs = mapParagraphRuns(srcPara, fixedRaw);
        const fixedText = runs.map(r => r.text).join('');
        if (countCJK(fixedText) < countCJK(recText)) {
          const updated = { id: srcPara.id, runs };
          emittedOverlay.set(srcPara.id, updated);
          emit({ type: 'paragraphUpdate', paragraph: updated });
          patchedAny = true;
        }
      }
      return patchedAny;
    }

    let patchedAny = false;
    const nextLines = [...repair.lines];
    for (const item of repair.dirtyLines) {
      const fixedRaw = repairedMap.get(item.tag);
      if (!fixedRaw) continue;
      const fixed = postProcessVietnamese(fixedRaw).replace(/\n+/g, ' ').trim();
      if (fixed && countCJK(fixed) < countCJK(item.text)) {
        nextLines[item.index] = fixed;
        patchedAny = true;
      }
    }
    if (patchedAny) {
      fullText = nextLines.join('\n');
      emit({ type: 'replace', text: fullText });
    }
    return patchedAny;
  }

  async function run(connection, emit, signal) {
    await connection.translate(request, event => handleEvent(event, emit, { deferDone: true }), signal);
    if (!deferredDone) return;

    const repair = buildRepairRequest();
    if (repair && !signal?.aborted) {
      let rawRepair = '';
      try {
        await connection.translate(repair.request, event => {
          if (event.type === 'delta') rawRepair += String(event.text ?? '');
        }, signal);
        if (!signal?.aborted && rawRepair.trim()) {
          applyRepairOutput(repair, rawRepair, emit);
        }
      } catch (error) {
        if (signal?.aborted || error?.name === 'AbortError') throw error;
        // Best-effort repair: keep the already-streamed translation intact on transient failure.
      }
    }

    emit(deferredDone);
  }

  return { request, handleEvent, buildRepairRequest, applyRepairOutput, run };
}
