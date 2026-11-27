(() => {
  if (globalThis.InkportRegion) return;
  globalThis.InkportRegion = function createRegion({ trusted = false, production = false } = {}) {
    const D = globalThis.InkportDetector;
    let all = [], start = -1, end = -1, current = null, choosing = null, listener = () => {}, marks = [], closed = false, drag = null, scrollFrame = null;
    const handles = {};
    const highlightName = production ? 'inkport-region' : 'inkport-' + Math.random().toString(36).slice(2);
    const state = () => ({ text: current?.text || '', count: current?.blocks.length || 0, valid: !drag && Boolean(current?.valid()) });
    const emit = (message, error = false) => listener({ type: 'region', ...state(), ...(message ? { message, error } : {}) });
    function clear(removeHandles = true) {
      globalThis.CSS?.highlights?.delete(highlightName);
      for (const mark of marks) mark.remove(); marks = [];
      if (removeHandles) for (const kind of Object.keys(handles)) { handles[kind].remove(); delete handles[kind]; }
    }
    function marker(kind, rect) {
      let label = handles[kind];
      if (!label) {
        label = document.createElement('div'); label.dataset.inkport = 'mark'; label.dataset.boundary = kind;
        label.textContent = kind === 'start' ? 'ĐẦU' : 'CUỐI';
        label.title = 'Giữ và kéo để đổi mốc theo đoạn văn. Esc để hủy.';
        label.setAttribute('role', 'button'); label.tabIndex = 0;
        label.setAttribute('aria-label', `Kéo mốc ${kind === 'start' ? 'đầu' : 'cuối'} hoặc Enter để chọn đoạn`);
        label.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:auto;background:#17604b;color:white;font:12px system-ui;padding:5px 8px;border-radius:4px;cursor:grab;touch-action:none;user-select:none;box-shadow:0 1px 4px #0004';
        label.addEventListener('pointerdown', event => beginDrag(event, kind, label));
        label.addEventListener('lostpointercapture', event => { if (drag?.pointerId === event.pointerId) stopDrag(true); });
        label.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); });
        label.addEventListener('keydown', event => {
          if ((event.key === 'Enter' || event.key === ' ') && (!trusted || event.isTrusted)) {
            event.preventDefault(); choosing = kind; emit('Bấm đoạn văn để đặt lại mốc.');
          }
        });
        handles[kind] = label; document.documentElement.append(label);
      }
      label.style.left = `${Math.max(0, Math.min(innerWidth - 60, rect.left))}px`;
      // Mốc ngoài màn hình ở nguyên theo văn bản, không dồn hai mốc vào mép viewport.
      label.style.top = `${rect.top}px`;
    }
    function blockAt(target, x, y) {
      for (let element = target; element; element = element.parentElement) {
        const matching = all.map((block, index) => ({ block, index })).filter(({block}) => block.element === element);
        if (matching.length === 1) return matching[0].index;
        for (const {block, index} of matching) for (const node of block.nodes) {
          const range = document.createRange(); range.selectNodeContents(node);
          if (Array.from(range.getClientRects()).some(rect => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)) return index;
        }
      }
      return -1;
    }
    function beginDrag(event, kind, label) {
      if (closed || drag || choosing || (trusted && !event.isTrusted) || event.button !== 0 || event.isPrimary === false || !current?.valid()) return;
      event.preventDefault(); event.stopPropagation();
      let scroller = current.blocks[0].element.parentElement;
      while (scroller && scroller !== document.body && scroller !== document.documentElement) {
        const css = getComputedStyle(scroller);
        if (/(auto|scroll)/.test(css.overflowY) && scroller.scrollHeight > scroller.clientHeight) break;
        scroller = scroller.parentElement;
      }
      if (!scroller || scroller === document.body || scroller === document.documentElement) scroller = null;
      drag = { kind, label, pointerId: event.pointerId, start, end, current, scroller, dirty: false, x: event.clientX, y: event.clientY };
      try { label.setPointerCapture(event.pointerId); } catch {}
      label.style.cursor = 'grabbing'; emit('Kéo tới đoạn muốn lấy, thả để xác nhận. Esc để hủy.');
      scrollFrame = requestAnimationFrame(autoScroll);
    }
    function moveBoundary() {
      if (!drag || !current) return;
      const stack = document.elementsFromPoint(drag.x, drag.y);
      const target = stack.find(element => !element.closest('[data-inkport="mark"],[data-inkport="highlight"]'));
      if (!target || target.closest('[data-inkport]')) return;
      const index = blockAt(target, drag.x, drag.y);
      if (index < 0) return;
      if ((drag.kind === 'start' && index > end) || (drag.kind === 'end' && index < start)) {
        emit('Mốc đầu phải trước mốc cuối. Kéo về đoạn hợp lệ.', true); return;
      }
      if ((drag.kind === 'start' ? start : end) === index) return;
      if (!current.valid()) return;
      const nextStart = drag.kind === 'start' ? index : start, nextEnd = drag.kind === 'end' ? index : end;
      let next;
      if (drag.current.range) {
        const range = drag.current.range.cloneRange();
        if (drag.kind === 'start') range.setStart(all[nextStart].nodes[0], 0);
        else { const node = all[nextEnd].nodes.at(-1); range.setEnd(node, node.length); }
        next = D.fromSelection({ rangeCount: 1, isCollapsed: range.collapsed, getRangeAt: () => range });
      } else next = D.snapshot(all.slice(nextStart, nextEnd + 1));
      start = nextStart; end = nextEnd;
      update(next, 'Đang chỉnh vùng chọn; thả để xác nhận.');
    }
    function moveDrag(event) {
      if (!drag || event.pointerId !== drag.pointerId || (trusted && !event.isTrusted)) return;
      event.preventDefault(); event.stopPropagation(); drag.x = event.clientX; drag.y = event.clientY; drag.dirty = true;
    }
    function autoScroll() {
      if (!drag || closed) return;
      const rect = drag.scroller?.getBoundingClientRect();
      const top = Math.max(0, rect?.top ?? 0), bottom = Math.min(innerHeight, rect?.bottom ?? innerHeight);
      const edge = Math.min(56, (bottom - top) / 3), y = drag.y;
      const delta = y < top + edge ? -Math.ceil((top + edge - Math.max(top, y)) / 3) : y > bottom - edge ? Math.ceil((Math.min(bottom, y) - bottom + edge) / 3) : 0;
      if (delta) { if (drag.scroller) drag.scroller.scrollBy(0, delta); else window.scrollBy(0, delta); }
      if (drag.dirty || delta) { drag.dirty = false; moveBoundary(); }
      scrollFrame = requestAnimationFrame(autoScroll);
    }
    function stopDrag(restore = false, silent = false) {
      if (!drag) return;
      const previous = drag; drag = null;
      cancelAnimationFrame(scrollFrame); scrollFrame = null;
      try { previous.label.releasePointerCapture(previous.pointerId); } catch {}
      previous.label.style.cursor = 'grab';
      if (restore) { start = previous.start; end = previous.end; current = previous.current; }
      if (restore || !silent) paint();
      if (!silent) { emit(restore ? 'Đã hủy kéo; giữ vùng chọn trước đó.' : 'Đã cập nhật vùng chọn.'); }
    }
    function endDrag(event) {
      if (!drag || event.pointerId !== drag.pointerId || (trusted && !event.isTrusted)) return;
      event.preventDefault(); event.stopPropagation();
      if (event.type === 'pointerup') { drag.x = event.clientX; drag.y = event.clientY; moveBoundary(); }
      stopDrag(event.type === 'pointercancel');
    }
    function keyDrag(event) {
      if (drag && event.key === 'Escape' && (!trusted || event.isTrusted)) { event.preventDefault(); event.stopPropagation(); stopDrag(true); }
    }
    function paint() {
      clear(false); if (!current || (!drag && !current.valid())) { clear(); return; }
      const ranges = current.range ? [current.range] : current.nodes.map(({node}) => { const range = document.createRange(); range.selectNodeContents(node); return range; });
      if (globalThis.CSS?.highlights && globalThis.Highlight) {
        if (!production) { const sheet = document.createElement('style'); sheet.dataset.inkport = 'highlight'; sheet.textContent = `::highlight(${highlightName}){background-color:#ffe9a1;color:inherit}`; document.documentElement.append(sheet); marks.push(sheet); }
        CSS.highlights.set(highlightName, new Highlight(...ranges));
      } else {
        for (const range of ranges) for (const rect of range.getClientRects()) { const mark = document.createElement('div'); mark.dataset.inkport = 'mark'; mark.style.cssText = `position:fixed;pointer-events:none;z-index:2147483645;background:#faca5040;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px`; document.documentElement.append(mark); marks.push(mark); }
      }
      marker('start', ranges[0].getBoundingClientRect()); const last = ranges.at(-1).getBoundingClientRect(); marker('end', { left: last.left, top: last.bottom });
    }
    function update(next, message) { current = next; paint(); emit(message); }
    function detect() {
      stopDrag(true, true); choosing = null; const result = D.detect(); all = D.blocks();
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
    document.addEventListener('pointermove', moveDrag, { capture: true, passive: false });
    document.addEventListener('pointerup', endDrag, true);
    document.addEventListener('pointercancel', endDrag, true);
    document.addEventListener('keydown', keyDrag, true);
    const observer = new MutationObserver(records => {
      if (!current || current.valid() || records.every(record => record.target.closest?.('[data-inkport]'))) return;
      stopDrag(false, true); current = null; all = []; start = end = -1; choosing = null; clear(); emit('Nội dung trang đã thay đổi; vùng cũ không còn hợp lệ. Bấm Nhận diện lại trước khi dịch.', true);
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style','class','hidden','aria-hidden','open'] });
    window.addEventListener('scroll', paint, true); window.addEventListener('resize', paint);
    return {
      onChange(fn) { listener = fn; }, state,
      command(command) {
        if (closed) return;
        stopDrag(true, true);
        if (command === 'detect') detect();
        if (command === 'start' || command === 'end') { if (!all.length) all = D.blocks(); choosing = command; emit(`Bấm đoạn văn để đặt mốc ${command === 'start' ? 'đầu' : 'cuối'}.`); }
        if (command === 'selection') try { const next = D.fromSelection(window.getSelection()); all = D.blocks(); start = all.findIndex(b => b.nodes[0] === next.blocks[0].nodes[0]); end = all.findIndex(b => b.nodes[0] === next.blocks.at(-1).nodes[0]); update(next, 'Đã lấy đúng phần văn bản bôi đen.'); } catch (error) { emit(error.message, true); }
      },
      close() { if (closed) return; closed = true; stopDrag(false, true); observer.disconnect(); document.removeEventListener('pointermove', moveDrag, true); document.removeEventListener('pointerup', endDrag, true); document.removeEventListener('pointercancel', endDrag, true); document.removeEventListener('keydown', keyDrag, true); document.removeEventListener('click', choose, true); window.removeEventListener('scroll', paint, true); window.removeEventListener('resize', paint); clear(); }
    };
  };
})();
