(() => {
  function transport() {
    let listener = () => {}, controller, interval, closed = false, prompts = {};
    let paragraphParser = null, activeId = null;
    const emit = event => {
      if (closed) return;
      if (paragraphParser && (event.type === 'delta' || event.type === 'done')) {
        try { if (event.type === 'delta') { paragraphParser.push(event.text); return; } paragraphParser.finish(); }
        catch (error) { clearInterval(interval); controller?.abort(); paragraphParser = null; listener({type: 'error', operation: 'translate', requestId: activeId, message: error.message}); return; }
      }
      listener(event);
    };
    async function real(type, input, requestId) {
      try {
        const response = await fetch('/api/' + type, input ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal: controller.signal } : {});
        if (!response.ok) { const body = await response.json(); throw Error(body.error); }
        if (type !== 'translate') { emit({ type, requestId, ...await response.json() }); return; }
        const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = '', completed = false;
        while (true) { const chunk = await reader.read(); buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true }); let i;
          while ((i = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, i); buffer = buffer.slice(i + 1); if (line.trim()) { const event = JSON.parse(line); if (event.type === 'done') completed = true; emit({ ...event, operation: type, requestId }); } }
          if (chunk.done) break;
        } if (!completed) throw Error('Luồng kết thúc sớm; chưa hoàn tất.');
      } catch (e) { emit({ type: 'error', operation: type, requestId, message: e.name === 'AbortError' ? 'Đã hủy; bản dịch chưa hoàn tất.' : e.message }); }
    }
    return { onMessage(fn) { listener = fn; }, close() { closed = true; clearInterval(interval); controller?.abort(); }, send(message) {
      if (message.type === 'cancel') { clearInterval(interval); controller?.abort(); queueMicrotask(() => emit({ type: 'error', message: 'Đã hủy; bản dịch chưa hoàn tất.' })); return; }
      if (['heartbeat','overlaySettings','overlayClear'].includes(message.type)) return;
      if (message.type === 'promptsGet') { try { prompts = JSON.parse(localStorage.getItem('inkport-demo-prompts') || '{}'); } catch {} queueMicrotask(() => emit({ type: 'prompts', prompts })); return; }
      if (message.type === 'promptSave') { prompts[message.name] = message.prompt; localStorage.setItem('inkport-demo-prompts', JSON.stringify(prompts)); emit({ type: 'saved', requestId: message.requestId }); return; }
      const mode = document.getElementById('mode').value;
      if (message.type === 'translate') {
        activeId = message.requestId; paragraphParser = null;
        if (message.input.mode === 'overlay') {
          paragraphParser = InkportParagraphs.parser(message.input.paragraphs, (paragraph, count) => listener({type: 'paragraph', requestId: activeId, paragraph, count, total: message.input.paragraphs.length}));
          listener({type: 'overlayStart', requestId: activeId, count: message.input.paragraphs.length});
        }
      }
      if (mode === 'real') { controller = new AbortController(); real(message.type, message.input, message.requestId); return; }
      if (message.type === 'status') { queueMicrotask(() => emit({ type: 'status', enabled: true, expired: false })); return; }
      if (message.type === 'models') { queueMicrotask(() => emit({ type: 'models', models: [{ slug: 'demo', name: 'Model mô phỏng · không gửi mạng' }] })); return; }
      if (message.type !== 'translate') return;
      if (mode === 'error') { queueMicrotask(() => emit({ type: 'error', message: 'Mô phỏng: hết hạn mức. Hãy kiểm tra gói ChatGPT trong backend.' })); return; }
      let output = `BẢN DỊCH MÔ PHỎNG — không phải kết quả AI\n\n${message.input.text}\n\n[Đã nhận prompt: ${message.input.instructions}]`;
      if (message.input.mode === 'overlay') output = message.input.paragraphs.map((paragraph, index) => JSON.stringify({id: mode === 'malformed' && index === 1 ? 'p999' : paragraph.id, runs: paragraph.runs.map(run => ({...run, text: run.text.trim() ? 'Bản dịch mô phỏng: ' + run.text + ' — ' + run.text.repeat(2) : run.text}))})).join('\n') + '\n';
      let offset = 0; clearInterval(interval); interval = setInterval(() => {
        emit({ type: 'delta', text: output.slice(offset, offset + 50) }); offset += 50;
        if (offset >= output.length) { clearInterval(interval); emit({ type: 'done' }); }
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
