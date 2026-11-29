(() => {
  if (globalThis.InkportRegion) return;
  globalThis.InkportRegion = function createRegion({ trusted = false, production = false } = {}) {
    const D = globalThis.InkportDetector;
    let all = [], start = -1, end = -1, current = null, choosing = null, listener = () => {}, marks = [], closed = false, drag = null, scrollFrame = null, pendingStart = null, refreshTimer = null, refreshDeadline = null, autoScope = null;
    const handles = {};
    let revision = 0, contextCandidate = null;
    let overlay = null, overlaySegments = null, overlayRequest = null;
    function clearOverlay() { overlay?.close(); overlay = null; overlaySegments = null; overlayRequest = null; }
    const highlightName = production ? 'inkport-region' : 'inkport-' + Math.random().toString(36).slice(2);
    const state = () => ({ revision, text: current?.text || '', count: current?.blocks.length || 0, valid: !drag && Boolean(current?.valid()) && scopeValid() });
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
        label.title = 'Giữ và kéo để đổi mốc theo từ. Esc để hủy.';
        label.setAttribute('role', 'button'); label.tabIndex = 0;
        label.setAttribute('aria-label', `Kéo mốc ${kind === 'start' ? 'đầu' : 'cuối'} hoặc Enter để chọn từ`);
        label.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:auto;background:#17604b;color:white;font:12px system-ui;padding:5px 8px;border-radius:4px;cursor:grab;touch-action:none;user-select:none;box-shadow:0 1px 4px #0004';
        label.addEventListener('pointerdown', event => beginDrag(event, kind, label));
        label.addEventListener('lostpointercapture', event => { if (drag?.pointerId === event.pointerId) stopDrag(true); });
        label.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); });
        label.addEventListener('keydown', event => {
          if ((event.key === 'Enter' || event.key === ' ') && (!trusted || event.isTrusted)) {
            event.preventDefault(); choosing = kind; emit('Bấm vào từ để đặt lại mốc.');
          }
        });
        handles[kind] = label; document.documentElement.append(label);
      }
      // Keep the start badge above its source line so the word stays clickable.
      label.style.transform = kind === 'start' ? 'translateY(-100%)' : 'none';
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
    function withoutBoundaryBadges(read) {
      const previous = Object.values(handles).map(label => [label, label.style.getPropertyValue('pointer-events'), label.style.getPropertyPriority('pointer-events')]);
      try {
        for (const [label] of previous) label.style.setProperty('pointer-events', 'none', 'important');
        return read();
      } finally {
        for (const [label, value, priority] of previous) {
          if (value) label.style.setProperty('pointer-events', value, priority);
          else label.style.removeProperty('pointer-events');
        }
      }
    }
    // Caret trả offset UTF-16; phân đoạn trên toàn bộ block để từ qua thẻ inline vẫn nguyên vẹn.
    function pointBoundary(index, x, y, kind, exact = false) {
      const block = all[index];
      const caret = withoutBoundaryBadges(() => {
        const position = document.caretPositionFromPoint?.(x, y);
        if (position) return { node: position.offsetNode, offset: position.offset };
        const range = document.caretRangeFromPoint?.(x, y);
        return range ? { node: range.startContainer, offset: range.startOffset } : null;
      });
      if (!caret || !block.nodes.includes(caret.node)) {
        // Trình duyệt không cung cấp caret: giữ thao tác chọn đoạn dự phòng.
        if (exact || document.caretPositionFromPoint || document.caretRangeFromPoint) return null;
        const node = kind === 'start' ? block.nodes[0] : block.nodes.at(-1);
        return { node, offset: kind === 'start' ? 0 : node.length };
      }
      let text = ''; const positions = [];
      for (const node of block.nodes) {
        if (positions.length) {
          const between = document.createRange(); between.setStartAfter(positions.at(-1).node); between.setEndBefore(node);
          if (between.cloneContents().querySelector('br')) text += '\n';
        }
        positions.push({ node, from: text.length, to: text.length + node.length });
        text += node.textContent;
      }
      let offset = positions.find(part => part.node === caret.node).from + caret.offset;
      let segments;
      if (globalThis.Intl?.Segmenter) {
        let segmenter;
        try { segmenter = new Intl.Segmenter(document.documentElement.lang || undefined, { granularity: 'word' }); }
        catch { segmenter = new Intl.Segmenter(undefined, { granularity: 'word' }); }
        segments = Array.from(segmenter.segment(text));
      } else {
        segments = Array.from(text.matchAll(/\s+|[\p{L}\p{N}\p{M}]+|[^\s]/gu), match => ({ index: match.index, segment: match[0] }));
      }
      let hitOffset = null;
      if (exact) {
        // A caret can fall on either side of a glyph. Confirm the glyph under
        // the pointer before segmenting, rather than guessing from caret affinity.
        for (const probe of [offset, offset - 1]) {
          const part = positions.find(part => probe >= part.from && probe < part.to);
          if (!part) continue;
          const local = probe - part.from;
          const glyph = document.createRange(); glyph.setStart(part.node, local); glyph.setEnd(part.node, local + 1);
          if (Array.from(glyph.getClientRects()).some(rect => x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom)) { hitOffset = probe; break; }
        }
        if (hitOffset === null) return null;
      }
      const probe = exact ? hitOffset : kind === 'end' ? Math.max(0, offset - 1) : Math.min(offset, Math.max(0, text.length - 1));
      const segment = segments.find(part => probe >= part.index && probe < part.index + part.segment.length);
      if (exact && (!segment || !/\S/u.test(segment.segment))) return null;
      if (segment) offset = kind === 'start' ? segment.index : segment.index + segment.segment.length;
      for (const part of positions) {
        if (offset >= part.from && offset <= part.to) return { node: part.node, offset: offset - part.from };
      }
      return null;
    }
    function editable(node) {
      let element = node?.nodeType === 1 ? node : node?.parentElement;
      if (element?.closest('input,textarea,select')) return true;
      for (; element; element = element.parentElement) {
        const value = element.getAttribute('contenteditable')?.toLowerCase();
        if (value === 'false') return false;
        if (value === '' || value === 'true' || value === 'plaintext-only') return true;
      }
      return document.designMode?.toLowerCase() === 'on';
    }
    function boundaryRange() {
      if (current?.range) return current.range.cloneRange();
      const range = document.createRange();
      range.setStart(all[start].nodes[0], 0);
      const last = all[end].nodes.at(-1); range.setEnd(last, last.length);
      return range;
    }
    function setBoundary(index, point, kind) {
      if (!point || !current?.valid()) return false;
      const range = boundaryRange(), candidate = document.createRange(), opposite = document.createRange();
      candidate.setStart(point.node, point.offset); candidate.collapse(true);
      if (kind === 'start') opposite.setStart(range.endContainer, range.endOffset);
      else opposite.setStart(range.startContainer, range.startOffset);
      opposite.collapse(true);
      const order = candidate.compareBoundaryPoints(0, opposite);
      if ((kind === 'start' && order >= 0) || (kind === 'end' && order <= 0)) {
        emit('Mốc đầu phải trước mốc cuối; mốc cuối phải ở sau mốc đầu.', true); return false;
      }
      if (kind === 'start' && range.startContainer === point.node && range.startOffset === point.offset) return true;
      if (kind === 'end' && range.endContainer === point.node && range.endOffset === point.offset) return true;
      if (kind === 'start') range.setStart(point.node, point.offset);
      else range.setEnd(point.node, point.offset);
      let next;
      try { next = D.fromSelection({ rangeCount: 1, isCollapsed: range.collapsed, getRangeAt: () => range }); }
      catch (error) { emit(error.message, true); return false; }
      if (kind === 'start') start = index; else end = index;
      autoScope = null;
      update(next, drag ? 'Đang chỉnh vùng chọn; thả để xác nhận.' : 'Đã cập nhật vùng chọn.');
      return true;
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
      drag = { kind, label, pointerId: event.pointerId, start, end, current, autoScope, scroller, dirty: false, x: event.clientX, y: event.clientY };
      try { label.setPointerCapture(event.pointerId); } catch {}
      label.style.cursor = 'grabbing'; emit('Kéo tới từ muốn lấy, thả để xác nhận. Esc để hủy.');
      scrollFrame = requestAnimationFrame(autoScroll);
    }
    function moveBoundary() {
      if (!drag || !current) return;
      const stack = document.elementsFromPoint(drag.x, drag.y);
      const target = stack.find(element => !element.closest('[data-inkport="mark"],[data-inkport="highlight"]'));
      if (!target || target.closest('[data-inkport]')) return;
      const index = blockAt(target, drag.x, drag.y);
      if (index < 0) return;
      setBoundary(index, pointBoundary(index, drag.x, drag.y, drag.kind), drag.kind);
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
      if (restore) { start = previous.start; end = previous.end; current = previous.current; autoScope = previous.autoScope; }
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
      const firstRange = ranges[0].cloneRange(), lastRange = ranges.at(-1).cloneRange();
      firstRange.collapse(true); lastRange.collapse(false);
      marker('start', firstRange.getBoundingClientRect()); const last = lastRange.getBoundingClientRect(); marker('end', { left: last.left, top: last.bottom });
    }
    function update(next, message) { contextCandidate = null; revision++; clearOverlay(); current = next; paint(); emit(message); }
    function cancelRefresh() {
      clearTimeout(refreshTimer); clearTimeout(refreshDeadline);
      refreshTimer = refreshDeadline = null;
    }
    function scopeValid() {
      if (!autoScope) return true;
      if (!autoScope.root.isConnected) return false;
      const nodes = D.blocks(autoScope.root).flatMap(block => block.nodes);
      return nodes.length === autoScope.nodes.length && nodes.every((node, index) => node === autoScope.nodes[index]);
    }
    function reset() {
      contextCandidate = null; revision++; clearOverlay();
      stopDrag(false, true); current = null; all = []; start = end = -1;
      choosing = null; pendingStart = null; autoScope = null; clear();
    }
    function detect() {
      cancelRefresh(); reset(); const result = D.detect(); all = D.blocks();
      if (!result.confident) { emit('Chưa nhận diện được nội dung chương. Inkport sẽ tự cập nhật khi nội dung trang thay đổi.', true); return; }
      start = all.findIndex(b => b.nodes[0] === result.blocks[0].nodes[0]); end = all.findIndex(b => b.nodes[0] === result.blocks.at(-1).nodes[0]);
      let root = result.blocks[0].element;
      while (!root.contains(result.blocks.at(-1).element)) root = root.parentElement;
      if (root.matches('p,blockquote,li,h1,h2,h3,td') && root.parentElement && !root.parentElement.matches('body,html')) root = root.parentElement;
      autoScope = { root, nodes: D.blocks(root).flatMap(block => block.nodes) };
      update(D.snapshot(all.slice(start, end + 1)));
    }
    function choose(event) {
      if (!choosing || (trusted && !event.isTrusted) || event.composedPath().some(node => node.dataset?.inkport)) return;
      const target = event.target;
      const index = blockAt(target, event.clientX, event.clientY);
      if (index < 0) { emit('Hãy bấm một đoạn văn hợp lệ trong trang.', true); return; }
      event.preventDefault(); event.stopImmediatePropagation();
      if (current?.valid()) {
        if (setBoundary(index, pointBoundary(index, event.clientX, event.clientY, choosing), choosing)) choosing = null;
        return;
      }
      const point = pointBoundary(index, event.clientX, event.clientY, choosing);
      if (!point) { emit('Hãy bấm vào chữ trong nội dung trang.', true); return; }
      if (choosing === 'start') {
        start = index; pendingStart = point; choosing = null;
        emit('Đã đặt mốc đầu. Tiếp tục chọn mốc cuối.'); return;
      }
      if (!pendingStart || start < 0 || index < start) { emit('Chọn mốc đầu trước; mốc cuối phải ở sau mốc đầu.', true); return; }
      const range = document.createRange(); range.setStart(pendingStart.node, pendingStart.offset); range.setEnd(point.node, point.offset);
      if (range.collapsed) { emit('Mốc cuối phải ở sau mốc đầu.', true); return; }
      try {
        const next = D.fromSelection({ rangeCount: 1, isCollapsed: false, getRangeAt: () => range });
        if (!next.valid()) { emit('Nội dung trang đang thay đổi. Chờ vùng gốc tự cập nhật.', true); return; }
        end = index; choosing = null; pendingStart = null; update(next, 'Đã cập nhật vùng chọn.');
      } catch (error) { emit(error.message, true); }
    }
    document.addEventListener('click', choose, true);
    document.addEventListener('pointermove', moveDrag, { capture: true, passive: false });
    document.addEventListener('pointerup', endDrag, true);
    document.addEventListener('pointercancel', endDrag, true);
    document.addEventListener('keydown', keyDrag, true);
    function ownMutation(record) {
      const element = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (element?.closest('[data-inkport]')) return true;
      return record.type === 'childList' && [...record.addedNodes, ...record.removedNodes].every(node => node.nodeType === 1 && node.matches('[data-inkport]'));
    }
    const observer = new MutationObserver(records => {
      if (closed || records.every(ownMutation) || (current?.valid() && scopeValid())) return;
      // Vô hiệu ngay, nhưng đợi trang dịch/render xong một nhịp mới lấy snapshot mới.
      clearTimeout(refreshTimer);
      if (current) {
        reset(); emit('Nội dung trang đang thay đổi. Inkport đang cập nhật vùng gốc…', true);
      }
      refreshTimer = setTimeout(detect, 300);
      // Bình luận/quảng cáo liên tục không được khiến việc cập nhật chờ vô hạn.
      if (refreshDeadline === null) refreshDeadline = setTimeout(detect, 1000);
    });
    observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style','class','hidden','aria-hidden','open'] });
    window.addEventListener('scroll', paint, true); window.addEventListener('resize', paint);
    return {
      onChange(fn) { listener = fn; }, state,
      captureContext(event) {
        contextCandidate = null;
        if (closed || drag || choosing || (trusted && !event.isTrusted) || !state().valid) return false;
        const path = event.composedPath();
        const boundaryBadge = Object.values(handles).some(label => path.includes(label));
        if (!boundaryBadge && path.some(node => node.dataset?.inkport)) return false;
        // Boundary badges can cover the clicked word after a previous move.
        // Only our own badges allow reading through to the original source.
        const target = boundaryBadge ? withoutBoundaryBadges(() => document.elementFromPoint(event.clientX, event.clientY)) : event.target;
        if (!target || target.closest?.('[data-inkport]') || editable(target)) return false;
        const index = blockAt(target, event.clientX, event.clientY);
        if (index < 0) return false;
        const first = pointBoundary(index, event.clientX, event.clientY, 'start', true);
        const last = pointBoundary(index, event.clientX, event.clientY, 'end', true);
        if (!first || !last || editable(first.node) || editable(last.node)) return false;
        contextCandidate = { index, first, last, target, revision, snapshot: D.snapshot([all[index]]) };
        return true;
      },
      applyContext(kind) {
        const candidate = contextCandidate; contextCandidate = null;
        if (!candidate || closed || drag || choosing || !['start','end'].includes(kind) ||
            candidate.revision !== revision || !state().valid || !candidate.snapshot.valid() ||
            editable(candidate.target) || editable(candidate.first.node) || editable(candidate.last.node)) return false;
        return setBoundary(candidate.index, kind === 'start' ? candidate.first : candidate.last, kind);
      },
      prepareOverlay(requestId, resume = false) {
        if (!state().valid) throw Error('Vùng gốc đã thay đổi.');
        if (resume && overlaySegments) {
          const fresh = globalThis.InkportParagraphs.build(current);
          if (!overlaySegments || JSON.stringify(globalThis.InkportParagraphs.metadata(fresh)) !== JSON.stringify(globalThis.InkportParagraphs.metadata(overlaySegments))) throw Error('Phiên dịch đã thay đổi. Đóng và mở lại Inkport.');
          overlayRequest = requestId;
          return globalThis.InkportParagraphs.metadata(overlaySegments);
        }
        clearOverlay();
        overlaySegments = globalThis.InkportParagraphs.build(current); overlayRequest = requestId;
        overlay = globalThis.InkportOverlay(overlaySegments);
        return globalThis.InkportParagraphs.metadata(overlaySegments);
      },
      overlayEvent(event) {
        if (event.type === 'overlayClear') { clearOverlay(); return; }
        if (event.type === 'overlaySettings') { overlay?.settings(event); return; }
        if (event.requestId === overlayRequest && state().valid && event.type === 'paragraph') overlay?.add(event.paragraph);
        if (event.requestId === overlayRequest && state().valid && event.type === 'paragraphUpdate') overlay?.update?.(event.paragraph);
      },
      command(command) {
        if (closed) return;
        contextCandidate = null;
        stopDrag(true, true);
        if (command === 'detect') detect();
        if (command === 'start' || command === 'end') { if (!all.length) all = D.blocks(); choosing = command; emit(`Bấm vào từ để đặt mốc ${command === 'start' ? 'đầu' : 'cuối'}.`); }
        if (command === 'selection') try { const next = D.fromSelection(window.getSelection()); cancelRefresh(); reset(); all = D.blocks(); start = all.findIndex(b => b.nodes[0] === next.blocks[0].nodes[0]); end = all.findIndex(b => b.nodes[0] === next.blocks.at(-1).nodes[0]); update(next, 'Đã lấy đúng phần văn bản bôi đen.'); } catch (error) { emit(error.message, true); }
      },
      close() { if (closed) return; closed = true; cancelRefresh(); reset(); observer.disconnect(); document.removeEventListener('pointermove', moveDrag, true); document.removeEventListener('pointerup', endDrag, true); document.removeEventListener('pointercancel', endDrag, true); document.removeEventListener('keydown', keyDrag, true); document.removeEventListener('click', choose, true); window.removeEventListener('scroll', paint, true); window.removeEventListener('resize', paint); }
    };
  };
})();
