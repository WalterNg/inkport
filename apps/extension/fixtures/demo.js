(() => {
  function transport() {
    let listener = () => {}, closed = false, prompts = {}, active = null, session = null;
    function emit(event, run = active) {
      if (closed || (run && (active !== run || run.controller.signal.aborted))) return;
      if (run?.parser && (event.type === 'delta' || event.type === 'done')) {
        try { if (event.type === 'delta') { run.parser.push(event.text); return; } run.parser.finish(); }
        catch (error) { clearInterval(run.interval); run.controller.abort(); active = null; listener({type: 'error', operation: 'translate', requestId: run.id, message: error.message}); return; }
      }
      listener({...event, ...(run ? {requestId: run.id, operation: 'translate'} : {})});
      if (run && ['error','done'].includes(event.type)) { clearInterval(run.interval); active = null; }
    }
    async function real(type, input, requestId, run) {
      try {
        const response = await fetch('/api/' + type, input ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal: run.controller.signal } : {});
        if (!response.ok) { const body = await response.json(); throw Error(body.error); }
        if (type !== 'translate') { emit({ type, requestId, ...await response.json() }, null); return; }
        const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = '', completed = false;
        try {
          while (true) { const chunk = await reader.read(); if (run.controller.signal.aborted) return; buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true }); let i;
            while ((i = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, i); buffer = buffer.slice(i + 1); if (line.trim()) { const event = JSON.parse(line); if (event.type === 'done') completed = true; emit(event, run); } }
            if (chunk.done) break;
          } if (!completed) throw Error('Luồng kết thúc sớm; chưa hoàn tất.');
        } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
      } catch (e) { emit({ type: 'error', operation: type, requestId, message: e.message }, run); }
    }
    return { onMessage(fn) { listener = fn; }, close() { closed = true; if (active) { clearInterval(active.interval); active.controller.abort(); } }, send(message) {
      if (message.type === 'cancel') {
        const run = active; if (!run) return;
        clearInterval(run.interval); run.controller.abort(); active = null;
        queueMicrotask(() => { if (!closed) listener({ type: 'error', operation: 'translate', requestId: run.id, message: 'Đã tạm dừng; bản dịch chưa hoàn tất.' }); }); return;
      }
      if (message.type === 'overlayClear') { session = null; return; }
      if (['heartbeat','overlaySettings'].includes(message.type)) return;
      if (message.type === 'promptsGet') { try { prompts = JSON.parse(localStorage.getItem('inkport-demo-prompts') || '{}'); } catch {} queueMicrotask(() => emit({ type: 'prompts', prompts }, null)); return; }
      if (message.type === 'promptSave') { prompts[message.name] = message.prompt; localStorage.setItem('inkport-demo-prompts', JSON.stringify(prompts)); emit({ type: 'saved', requestId: message.requestId }, null); return; }
      const mode = document.getElementById('mode').value;
      let run = null;
      if (message.type === 'translate') {
        if (active) return;
        run = {id: message.requestId, controller: new AbortController(), parser: null, interval: null}; active = run;
        if (message.input.mode === 'overlay') {
          if (!message.resume || !session) session = {paragraphs: message.input.paragraphs, count: 0};
          const ownSession = session, offset = session.count, remaining = session.paragraphs.slice(offset);
          listener({type: 'overlayStart', requestId: run.id, count: offset, total: session.paragraphs.length});
          if (!remaining.length) { emit({type: 'done'}, run); return; }
          message = {...message, input: {...message.input, paragraphs: remaining.map((paragraph,i) => ({...paragraph,id: `p${i+1}`})), text: remaining.map(paragraph => paragraph.runs.map(run => run.text).join('')).join('\n\n')}};
          run.parser = InkportParagraphs.parser(message.input.paragraphs, (paragraph, count) => {
            if (active !== run || run.controller.signal.aborted || session !== ownSession) return;
            session.count = offset + count;
            listener({type: 'paragraph', requestId: run.id, paragraph: {...paragraph,id: remaining[count-1].id}, count: session.count, total: session.paragraphs.length});
          });
        } else session = null;
      }
      if (mode === 'real') { real(message.type, message.input, message.requestId, run); return; }
      if (message.type === 'status') { queueMicrotask(() => emit({ type: 'status', enabled: true, expired: false }, null)); return; }
      if (message.type === 'models') { queueMicrotask(() => emit({ type: 'models', models: [{ slug: 'demo', name: 'Model mô phỏng · không gửi mạng' }] }, null)); return; }
      if (message.type !== 'translate') return;
      if (mode === 'error') { queueMicrotask(() => emit({ type: 'error', message: 'Mô phỏng: hết hạn mức. Hãy kiểm tra gói ChatGPT trong backend.' }, run)); return; }
      let output = `BẢN DỊCH MÔ PHỎNG — không phải kết quả AI\n\n${message.input.text}\n\n[Đã nhận prompt: ${message.input.instructions}]`;
      if (message.input.mode === 'overlay') output = message.input.paragraphs.map((paragraph, index) => JSON.stringify({id: mode === 'malformed' && index === 1 ? 'p999' : paragraph.id, runs: paragraph.runs.map(run => ({...run, text: run.text.trim() ? 'Bản dịch mô phỏng: ' + run.text + ' — ' + run.text.repeat(2) : run.text}))})).join('\n') + '\n';
      let offset = 0; run.interval = setInterval(() => {
        emit({ type: 'delta', text: output.slice(offset, offset + 50) }, run); offset += 50;
        if (offset >= output.length) { clearInterval(run.interval); emit({ type: 'done' }, run); }
      }, mode === 'slow' ? 800 : 50);
    } };
  }
  document.getElementById('open').onclick = () => { if (globalThis.__inkportClose) globalThis.__inkportClose(); globalThis.InkportPanel(transport()); };
  document.getElementById('rerender').onclick = () => { const chapter = document.getElementById('chapter'); const replacement = chapter.cloneNode(true); replacement.querySelector('p').textContent += ' Đây là DOM mới, vùng cũ phải bị từ chối.'; chapter.replaceWith(replacement); };
  document.getElementById('mode').onchange = () => { if (globalThis.__inkportClose) globalThis.__inkportClose(); globalThis.InkportPanel(transport()); };
  let reviews = 0;
  document.addEventListener('pointermove', event => {
    if (!document.getElementById('dynamic-reviews').checked) return;
    const paragraph = document.elementsFromPoint(event.clientX, event.clientY).map(el => el.closest('#chapter p:not([hidden])')).find(Boolean);
    if (!paragraph) return;
    let review = paragraph.querySelector('.review');
    if (!review) { review = document.createElement('span'); review.className = 'review'; review.style.cssText = 'font:12px system-ui;color:#888;padding:3px'; paragraph.append(review); }
    review.textContent = ` [${++reviews}]`;
  }, true);
})();
