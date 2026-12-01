(() => {
  if (globalThis.InkportProviders) return;

  const LOCAL_BACKEND = 'http://127.0.0.1:1455';
  const PRESETS = {
    gemini: {
      label: 'Google Gemini (OpenAI-compatible)',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      defaultModel: 'gemini-2.5-flash',
      models: [
        { slug: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
        { slug: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash-Lite' },
        { slug: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
      ],
    },
    deepseek: {
      label: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      defaultModel: 'deepseek-chat',
      models: [
        { slug: 'deepseek-chat', name: 'DeepSeek V3 (Chat)' },
        { slug: 'deepseek-reasoner', name: 'DeepSeek R1 (Reasoner)' },
      ],
    },
    openai: {
      label: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      defaultModel: 'gpt-4o-mini',
      models: [
        { slug: 'gpt-4o-mini', name: 'GPT-4o mini' },
        { slug: 'gpt-4.1-mini', name: 'GPT-4.1 mini' },
        { slug: 'gpt-4o', name: 'GPT-4o' },
      ],
    },
    custom: {
      label: 'Tùy chỉnh (OpenAI-compatible)',
      baseUrl: '',
      defaultModel: '',
      models: [],
    },
  };

  function isAllowedBaseUrl(raw) {
    if (typeof raw !== 'string' || !raw.trim() || raw.length > 500) return false;
    try {
      const url = new URL(raw.trim());
      if (url.protocol === 'https:') return true;
      if (url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost')) return true;
      return false;
    } catch {
      return false;
    }
  }

  function normalizeBaseUrl(raw) {
    return String(raw || '').trim().replace(/\/+$/, '');
  }

  function normalizeConfig(stored) {
    const raw = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
    const active = raw.active === 'byok' ? 'byok' : 'local-bridge';
    const byokRaw = raw.byok && typeof raw.byok === 'object' ? raw.byok : {};
    const preset = Object.hasOwn(PRESETS, byokRaw.preset) ? byokRaw.preset : 'gemini';
    const presetInfo = PRESETS[preset];
    const baseUrl = normalizeBaseUrl(byokRaw.baseUrl || presetInfo.baseUrl);
    const apiKey = typeof byokRaw.apiKey === 'string' ? byokRaw.apiKey.trim() : '';
    const model = typeof byokRaw.model === 'string' && byokRaw.model.trim()
      ? byokRaw.model.trim()
      : presetInfo.defaultModel;
    return { active, byok: { preset, baseUrl, apiKey, model } };
  }

  function sanitizePublicConfig(config) {
    return {
      active: config.active,
      byok: {
        preset: config.byok.preset,
        baseUrl: config.byok.baseUrl,
        model: config.byok.model,
        apiKeySet: Boolean(config.byok.apiKey),
      },
      presets: Object.fromEntries(
        Object.entries(PRESETS).map(([id, p]) => [id, { label: p.label, baseUrl: p.baseUrl, defaultModel: p.defaultModel, models: p.models }])
      ),
    };
  }

  function validateByokSave(patch, current) {
    const next = normalizeConfig({
      active: patch?.active ?? current.active,
      byok: {
        preset: patch?.byok?.preset ?? current.byok.preset,
        baseUrl: patch?.byok?.baseUrl !== undefined ? patch.byok.baseUrl : current.byok.baseUrl,
        model: patch?.byok?.model !== undefined ? patch.byok.model : current.byok.model,
        apiKey: patch?.byok?.clearKey
          ? ''
          : (typeof patch?.byok?.apiKey === 'string' && patch.byok.apiKey.trim() ? patch.byok.apiKey.trim() : current.byok.apiKey),
      },
    });
    if (next.active === 'byok') {
      if (!isAllowedBaseUrl(next.byok.baseUrl)) {
        throw Error('Base URL không hợp lệ. Chỉ chấp nhận HTTPS (hoặc localhost/127.0.0.1 khi test).');
      }
      if (!next.byok.apiKey) {
        throw Error('Hãy nhập API key trước khi kích hoạt chế độ BYOK.');
      }
      if (next.byok.apiKey.length > 500) {
        throw Error('API key vượt quá độ dài cho phép.');
      }
      if (next.byok.model && next.byok.model.length > 200) {
        throw Error('Tên model vượt quá độ dài cho phép.');
      }
    } else if (next.byok.baseUrl && !isAllowedBaseUrl(next.byok.baseUrl)) {
      throw Error('Base URL không hợp lệ. Chỉ chấp nhận HTTPS (hoặc localhost/127.0.0.1 khi test).');
    }
    return next;
  }

  function buildOverlaySystemPrompt(instructions, paragraphs) {
    const count = paragraphs.length;
    return [
      instructions.trim(),
      '',
      `ĐỊNH DẠNG ĐẦU RA BẮT BUỘC: Đầu vào gồm đúng ${count} đoạn được đánh dấu [[p1]] đến [[p${count}]].`,
      'Hãy dịch từng đoạn theo đúng thứ tự, giữ nguyên thẻ đánh dấu [[p1]], [[p2]]... ở đầu mỗi đoạn và KHÔNG thêm lời giải thích ngoài bản dịch.',
    ].join('\n');
  }

  function buildOverlayUserText(paragraphs) {
    return paragraphs.map(p => `[[${p.id}]] ${p.runs.map(r => r.text).join('')}`).join('\n\n');
  }

  function buildComicSystemPrompt(input) {
    const hasCandidates = Array.isArray(input.candidates) && input.candidates.length > 0;
    const userBlock = `HƯỚNG DẪN RIÊNG:\n${input.instructions.trim()}`;
    if (hasCandidates) {
      return `Bạn là biên dịch viên truyện tranh sang tiếng Việt.
Ảnh đã được đánh số sẵn các khung bong bóng ứng viên: #1, #2, #3...
Đọc chữ trong từng khung và dịch sang tiếng Việt NGẮN GỌN, tự nhiên, khẩu ngữ. Bỏ qua khung trống và SFX.
Nếu có bong bóng bị sót chưa đánh số, xuất thêm dòng JSON dùng "bbox":[y1,x1,y2,x2] (tọa độ 0..1000).
${userBlock}
ĐỊNH DẠNG ĐẦU RA (NDJSON — mỗi dòng đúng 1 JSON object, không markdown):
{"id":1,"kind":"dialogue","original":"chữ gốc","translation":"bản dịch ngắn"}
hoặc {"bbox":[y1,x1,y2,x2],"kind":"dialogue","original":"chữ gốc","translation":"bản dịch ngắn"}
Nếu không có thoại: {"empty":true}`;
    }
    return `Bạn là biên dịch viên truyện tranh sang tiếng Việt.
Phát hiện tất cả bong bóng thoại, suy nghĩ, hộp dẫn chuyện theo thứ tự từ trên xuống dưới và dịch sang tiếng Việt NGẮN GỌN, tự nhiên. Bỏ qua SFX.
${userBlock}
ĐỊNH DẠNG ĐẦU RA (NDJSON — mỗi dòng đúng 1 JSON object, không markdown):
{"bbox":[y1,x1,y2,x2],"kind":"dialogue","shape":"oval","original":"chữ gốc","translation":"bản dịch ngắn"}
Nếu không có thoại: {"empty":true}`;
  }

  function normalizeComicBubble(raw, candidates) {
    if (!raw || typeof raw !== 'object' || raw.empty) return null;
    const translation = typeof raw.translation === 'string' ? raw.translation.trim() : '';
    if (!translation) return null;
    let bbox = Array.isArray(raw.bbox) && raw.bbox.length === 4 ? raw.bbox.map(Number) : null;
    if (!bbox && Number.isInteger(raw.id) && Array.isArray(candidates)) {
      const match = candidates.find(c => c.id === raw.id);
      if (match && Array.isArray(match.bbox) && match.bbox.length === 4) bbox = match.bbox.map(Number);
    }
    if (!bbox || bbox.some(v => !Number.isFinite(v))) return null;
    const [y1, x1, y2, x2] = bbox;
    if (y2 <= y1 || x2 <= x1) return null;
    const kind = ['dialogue', 'shout', 'thought', 'narration'].includes(raw.kind) ? raw.kind : 'dialogue';
    const shape = ['oval', 'rect', 'cloud', 'jagged'].includes(raw.shape) ? raw.shape : (kind === 'narration' ? 'rect' : 'oval');
    return {
      bbox: [y1, x1, y2, x2],
      kind,
      shape,
      original: typeof raw.original === 'string' ? raw.original : '',
      translation,
      style: raw.style && typeof raw.style === 'object' ? raw.style : {
        textColor: '#111111',
        bgColor: '#ffffff',
        bold: kind === 'shout',
        italic: kind === 'thought',
        stroke: false,
        align: 'center',
      },
    };
  }

  function createNdjsonStream(executor, signal) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const emit = event => {
          if (signal?.aborted) return;
          controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
        };
        try {
          await executor(emit);
          controller.close();
        } catch (err) {
          if (err?.name === 'AbortError' || signal?.aborted) {
            try { controller.close(); } catch {}
            return;
          }
          try {
            controller.enqueue(encoder.encode(JSON.stringify({ type: 'error', message: err?.message || 'Lỗi dịch BYOK.' }) + '\n'));
            controller.close();
          } catch {}
        }
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' },
    });
  }

  async function readOpenAISseStream(response, signal, onDelta) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const stop = () => { reader.cancel().catch(() => {}); };
    signal?.addEventListener('abort', stop, { once: true });
    try {
      while (true) {
        const chunk = await reader.read();
        signal?.throwIfAborted();
        buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
        let at;
        while ((at = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, at).trim();
          buffer = buffer.slice(at + 1);
          if (!line || !line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') return;
          let parsed;
          try { parsed = JSON.parse(data); } catch { continue; }
          const delta = parsed?.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta.length) onDelta(delta);
        }
        if (chunk.done) break;
      }
    } finally {
      signal?.removeEventListener('abort', stop);
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }

  function createLocalBridgeProvider({ call }) {
    return {
      id: 'local-bridge',
      async status(signal) {
        return (await call('/extension/status', undefined, signal)).json();
      },
      async models(signal) {
        return (await call('/extension/models', undefined, signal)).json();
      },
      async translate(input, signal) {
        return call('/extension/translate', input, signal);
      },
      async fetchImage(payload, signal) {
        return (await call('/extension/fetch-image', payload, signal)).json();
      },
    };
  }

  function createByokProvider(byokConfig) {
    return {
      id: 'byok',
      async status() {
        const ready = Boolean(byokConfig.apiKey && isAllowedBaseUrl(byokConfig.baseUrl));
        const presetInfo = PRESETS[byokConfig.preset] || PRESETS.custom;
        return {
          enabled: ready,
          expired: false,
          provider: 'byok',
          label: presetInfo.label,
          message: ready ? '' : 'Chưa cấu hình API key hoặc Base URL cho chế độ BYOK.',
        };
      },
      async models() {
        const presetInfo = PRESETS[byokConfig.preset] || PRESETS.custom;
        const list = [...presetInfo.models];
        if (byokConfig.model && !list.some(m => m.slug === byokConfig.model)) {
          list.unshift({ slug: byokConfig.model, name: byokConfig.model });
        }
        return { models: list };
      },
      async translate(input, signal) {
        if (!byokConfig.apiKey || !isAllowedBaseUrl(byokConfig.baseUrl)) {
          throw Error('Chưa cấu hình API key hợp lệ trong Tùy chọn InkPort.');
        }
        const endpoint = `${byokConfig.baseUrl}/chat/completions`;
        const model = input.model || byokConfig.model || PRESETS[byokConfig.preset]?.defaultModel;
        if (!model) throw Error('Chưa chọn model để dịch.');

        let messages;
        if (input.mode === 'comic') {
          const userContent = [];
          const hints = [];
          if (input.context) hints.push(`Ngữ cảnh các trang trước:\n${input.context}`);
          if (Array.isArray(input.candidates) && input.candidates.length) {
            hints.push(`Đã khoanh sẵn ${input.candidates.length} khung ứng viên (#1..#${input.candidates.length}).`);
          }
          userContent.push({ type: 'text', text: hints.length ? hints.join('\n\n') : 'Hãy dịch lời thoại trong ảnh truyện tranh này.' });
          userContent.push({ type: 'image_url', image_url: { url: input.image } });
          messages = [
            { role: 'system', content: buildComicSystemPrompt(input) },
            { role: 'user', content: userContent },
          ];
        } else if (input.mode === 'overlay' && Array.isArray(input.paragraphs)) {
          messages = [
            { role: 'system', content: buildOverlaySystemPrompt(input.instructions, input.paragraphs) },
            { role: 'user', content: buildOverlayUserText(input.paragraphs) },
          ];
        } else {
          messages = [
            { role: 'system', content: input.instructions.trim() },
            { role: 'user', content: input.text },
          ];
        }

        const response = await fetch(endpoint, {
          method: 'POST',
          signal: signal || AbortSignal.timeout(60000),
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${byokConfig.apiKey}`,
          },
          body: JSON.stringify({ model, messages, stream: true }),
        });

        if (!response.ok) {
          let detail = '';
          try {
            const errJson = await response.json();
            detail = errJson?.error?.message || errJson?.message || '';
          } catch {}
          throw Error(detail || `API trả lỗi HTTP ${response.status}. Hãy kiểm tra API key, model và quyền truy cập.`);
        }

        if (input.mode === 'comic') {
          return createNdjsonStream(async emit => {
            let lineBuf = '';
            const bubbles = [];
            const flushLine = rawLine => {
              const trimmed = rawLine.trim().replace(/^```(?:json|ndjson)?/i, '').replace(/```$/, '').trim();
              if (!trimmed || !trimmed.startsWith('{')) return;
              try {
                const parsed = JSON.parse(trimmed);
                const bubble = normalizeComicBubble(parsed, input.candidates);
                if (bubble) {
                  bubbles.push(bubble);
                  emit({ type: 'comicBubble', bubble });
                }
              } catch {}
            };
            await readOpenAISseStream(response, signal, delta => {
              lineBuf += delta;
              let idx;
              while ((idx = lineBuf.indexOf('\n')) >= 0) {
                flushLine(lineBuf.slice(0, idx));
                lineBuf = lineBuf.slice(idx + 1);
              }
            });
            if (lineBuf.trim()) flushLine(lineBuf);
            emit({ type: 'comicBubbles', bubbles });
            emit({ type: 'done', usage: null });
          }, signal);
        }

        return createNdjsonStream(async emit => {
          await readOpenAISseStream(response, signal, delta => {
            emit({ type: 'delta', text: delta });
          });
          emit({ type: 'done', usage: null });
        }, signal);
      },
      async fetchImage() {
        throw Error('Chế độ BYOK không dùng proxy tải ảnh nền; chuyển sang chụp khung hiển thị.');
      },
    };
  }

  globalThis.InkportProviders = {
    LOCAL_BACKEND,
    PRESETS,
    isAllowedBaseUrl,
    normalizeConfig,
    sanitizePublicConfig,
    validateByokSave,
    createLocalBridgeProvider,
    createByokProvider,
  };
})();
