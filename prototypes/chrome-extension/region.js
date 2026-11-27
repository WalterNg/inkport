(() => {
  if (globalThis.InkportRegion) return;
  globalThis.InkportRegion = function createRegion({ trusted = false, production = false } = {}) {
    const D = globalThis.InkportDetector;
    let all = [], start = -1, end = -1, current = null, choosing = null, listener = () => {}, marks = [], closed = false;
    const highlightName = production ? 'inkport-region' : 'inkport-' + Math.random().toString(36).slice(2);
    const state = () => ({ text: current?.text || '', count: current?.blocks.length || 0, valid: Boolean(current?.valid()) });
    const emit = (message, error = false) => listener({ type: 'region', ...state(), ...(message ? { message, error } : {}) });
    function clear() { globalThis.CSS?.highlights?.delete(highlightName); for (const mark of marks) mark.remove(); marks = []; }
    function marker(text, rect) {
      const label = document.createElement('div'); label.dataset.inkport = 'mark'; label.textContent = text;
      label.style.cssText = `position:fixed;z-index:2147483646;pointer-events:none;background:#17604b;color:white;font:12px system-ui;padding:3px 6px;border-radius:4px;left:${Math.max(0, rect.left)}px;top:${Math.max(0, Math.min(innerHeight - 24, rect.top))}px`;
      document.documentElement.append(label); marks.push(label);
    }
    function paint() {
      clear(); if (!current?.valid()) return;
      const ranges = current.range ? [current.range] : current.nodes.map(({node}) => { const range = document.createRange(); range.selectNodeContents(node); return range; });
      if (globalThis.CSS?.highlights && globalThis.Highlight) {
        if (!production) { const sheet = document.createElement('style'); sheet.dataset.inkport = 'highlight'; sheet.textContent = `::highlight(${highlightName}){background-color:#ffe9a1;color:inherit}`; document.documentElement.append(sheet); marks.push(sheet); }
        CSS.highlights.set(highlightName, new Highlight(...ranges));
      } else {
        for (const range of ranges) for (const rect of range.getClientRects()) { const mark = document.createElement('div'); mark.dataset.inkport = 'mark'; mark.style.cssText = `position:fixed;pointer-events:none;z-index:2147483645;background:#faca5040;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px`; document.documentElement.append(mark); marks.push(mark); }
      }
      marker('ĐẦU', ranges[0].getBoundingClientRect()); const last = ranges.at(-1).getBoundingClientRect(); marker('CUỐI', { left: last.right - 42, top: last.bottom });
    }
    function update(next, message) { current = next; paint(); emit(message); }
    function detect() {
      choosing = null; const result = D.detect(); all = D.blocks();
      if (!result.confident) { current = null; clear(); start = end = -1; emit('Không chắc đây là một chương. Hãy bôi đen nội dung hoặc chọn mốc đầu và cuối bằng cách bấm đoạn trên trang.', true); return; }
      start = all.findIndex(b => b.nodes[0] === result.blocks[0].nodes[0]); end = all.findIndex(b => b.nodes[0] === result.blocks.at(-1).nodes[0]);
      update(D.snapshot(all.slice(start, end + 1)), 'Đã nhận diện. Kiểm tra vùng tô vàng và hai mốc trước khi dịch.');
    }
    function choose(event) {
      if (!choosing || (trusted && !event.isTrusted) || event.composedPath().some(node => node.dataset?.inkport)) return;
      const target = event.target;
      // Prefer the nearest ancestor of the clicked element; an ancestor direct-text block must not steal a nested paragraph.
      let index = -1;
      for (let element = target; element && index < 0; element = element.parentElement) index = all.findIndex(block => block.element === element);
      if (index < 0) { emit('Hãy bấm một đoạn văn hợp lệ trong trang.', true); return; }
      event.preventDefault(); event.stopImmediatePropagation();
      if (choosing === 'start') { if (end >= 0 && index > end) { emit('Mốc đầu phải trước mốc cuối.', true); return; } start = index; }
      else { if (start < 0 || index < start) { emit('Chọn mốc đầu trước; mốc cuối phải ở sau mốc đầu.', true); return; } end = index; }
      choosing = null;
      if (start >= 0 && end >= start) { const next = D.snapshot(all.slice(start, end + 1)); if (!next.valid()) { current = null; clear(); emit('DOM đã thay đổi. Hãy nhận diện lại.', true); return; } update(next, 'Đã cập nhật vùng chọn.'); }
      else emit('Đã đặt mốc đầu. Tiếp tục chọn mốc cuối.');
    }
    document.addEventListener('click', choose, true);
    const observer = new MutationObserver(records => {
      if (!current || current.valid() || records.every(record => record.target.closest?.('[data-inkport]'))) return;
      current = null; all = []; start = end = -1; choosing = null; clear(); emit('Nội dung trang đã thay đổi; vùng cũ không còn hợp lệ. Bấm Nhận diện lại trước khi dịch.', true);
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style','class','hidden','aria-hidden','open'] });
    window.addEventListener('scroll', paint, true); window.addEventListener('resize', paint);
    return {
      onChange(fn) { listener = fn; }, state,
      command(command) {
        if (closed) return;
        if (command === 'detect') detect();
        if (command === 'start' || command === 'end') { if (!all.length) all = D.blocks(); choosing = command; emit(`Bấm đoạn văn để đặt mốc ${command === 'start' ? 'đầu' : 'cuối'}.`); }
        if (command === 'selection') try { const next = D.fromSelection(window.getSelection()); all = D.blocks(); start = all.findIndex(b => b.nodes[0] === next.blocks[0].nodes[0]); end = all.findIndex(b => b.nodes[0] === next.blocks.at(-1).nodes[0]); update(next, 'Đã lấy đúng phần văn bản bôi đen.'); } catch (error) { emit(error.message, true); }
      },
      close() { if (closed) return; closed = true; observer.disconnect(); document.removeEventListener('click', choose, true); window.removeEventListener('scroll', paint, true); window.removeEventListener('resize', paint); clear(); }
    };
  };
})();
