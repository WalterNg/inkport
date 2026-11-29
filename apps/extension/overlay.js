(() => {
  if (globalThis.InkportOverlay) return;
  globalThis.InkportOverlay = function createOverlay(segments) {
    const entries = new Map(); let closed = false, visible = true, opacity = .94, frame = null;
    const HOVER_DELAY = 2500;
    let hoverEntry = null, hoverTimer = null, comparison = null, backdrop = null, pointer = null;
    let hoverProgress = null, progressAnimation = null;
    function clearHoverProgress() {
      progressAnimation?.cancel(); progressAnimation = null;
      hoverProgress?.remove(); hoverProgress = null;
    }
    function positionHoverProgress() {
      if (!hoverProgress || !pointer) return;
      const width = Math.min(112, Math.max(1, innerWidth - 16));
      hoverProgress.style.left = `${Math.max(8, Math.min(pointer.x + 14, innerWidth - width - 8))}px`;
      hoverProgress.style.top = `${Math.max(8, Math.min(pointer.y + 14, innerHeight - 40))}px`;
    }
    function showHoverProgress() {
      hoverProgress = document.createElement('div'); hoverProgress.dataset.inkport = 'hover-progress';
      hoverProgress.setAttribute('aria-hidden', 'true');
      hoverProgress.style.cssText = 'all:initial;position:fixed;z-index:2147483646;display:block;box-sizing:border-box;width:112px;max-width:calc(100vw - 16px);height:32px;pointer-events:none;';
      const shadow = hoverProgress.attachShadow({mode: 'open'});
      shadow.innerHTML = `<style>
        :host{pointer-events:none!important}*{box-sizing:border-box;pointer-events:none}
        .hint{display:flex;align-items:center;gap:7px;width:100%;height:32px;padding:4px 9px 4px 5px;border:1px solid #c6d3c8;border-radius:20px;background:#f8f5ec;color:#214b3c;box-shadow:0 2px 8px #17212526;font:500 12px/1.2 system-ui,sans-serif;white-space:nowrap;overflow:hidden}
        svg{display:block;width:24px;height:24px;flex:none}circle{fill:none;stroke-width:2.5}
        .track{stroke:#214b3c26}.progress{stroke:#214b3c;stroke-linecap:round;stroke-dasharray:100;stroke-dashoffset:100;transform:rotate(-90deg);transform-origin:12px 12px}
      </style><div class="hint"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><circle class="track" cx="12" cy="12" r="9"/><circle class="progress" cx="12" cy="12" r="9" pathLength="100"/></svg><span>So sánh</span></div>`;
      document.documentElement.append(hoverProgress); positionHoverProgress();
      progressAnimation = shadow.querySelector('.progress').animate?.(
        [{strokeDashoffset: '100'}, {strokeDashoffset: '0'}],
        {duration: HOVER_DELAY, easing: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'steps(5, end)' : 'linear', fill: 'forwards'}
      );
    }
    function endComparison() {
      clearTimeout(hoverTimer); hoverTimer = null; hoverEntry = null;
      clearHoverProgress(); comparison?.remove(); backdrop?.remove(); comparison = backdrop = null;
    }
    function contains(rect, point) {
      return rect && rect.right > rect.left && rect.bottom > rect.top && point && point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
    }
    function startComparison(entry) {
      hoverTimer = null; clearHoverProgress();
      if (closed || !visible || hoverEntry !== entry || !entry.segment.element.isConnected ||
          !contains(entry.hoverRect, pointer)) { endComparison(); return; }
      const rect = entry.box.getBoundingClientRect();
      backdrop = document.createElement('div'); backdrop.dataset.inkport = 'compare-backdrop';
      backdrop.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483645;pointer-events:none;background:rgba(23,33,37,.18);backdrop-filter:blur(4px);';
      comparison = document.createElement('div'); comparison.dataset.inkport = 'comparison';
      comparison.setAttribute('role', 'region'); comparison.setAttribute('aria-label', 'So sánh bản dịch và bản gốc');
      comparison.tabIndex = 0;
      const width = Math.min(rect.width, Math.max(1, innerWidth - 16));
      const left = Math.max(8, Math.min(rect.left, innerWidth - width - 8));
      const top = Math.max(8, Math.min(rect.top - 16, innerHeight - 120));
      comparison.style.cssText = `all:initial;position:fixed;z-index:2147483646;box-sizing:border-box;display:block;pointer-events:auto;overflow:auto;overscroll-behavior:contain;left:${left}px;top:${top}px;width:${width}px;max-height:${Math.max(1, innerHeight - top - 8)}px;border-radius:8px;box-shadow:0 8px 32px rgba(0,0,0,.25);`;
      const translated = entry.box.cloneNode(true);
      translated.dataset.inkport = 'compare-translation';
      // Keep the copied typography; remove placement and clipping from the reading overlay.
      for (const key of ['position','left','top','width','min-height','clip-path','z-index']) translated.style.removeProperty(key);
      translated.style.position = 'relative'; translated.style.pointerEvents = 'auto';
      // An opaque comparison surface prevents the original page showing through both versions.
      background(translated, getComputedStyle(entry.segment.element).color, 1);
      const original = translated.cloneNode(false); original.dataset.inkport = 'compare-original';
      original.style.borderTop = '1px solid currentColor'; original.style.paddingTop = '8px';
      // Reuse the normalized source runs, including context around partial selections.
      for (const run of [...(entry.segment.prefix || []), ...entry.segment.runs, ...(entry.segment.suffix || [])]) {
        const span = translated.firstElementChild.cloneNode(false); span.textContent = run.text;
        span.style.setProperty('font-weight', run.marks.includes('bold') ? '700' : '400', 'important');
        span.style.setProperty('font-style', run.marks.includes('italic') ? 'italic' : 'normal', 'important'); original.append(span);
      }
      comparison.append(translated, original); document.documentElement.append(backdrop, comparison);
    }
    function onPointerMove(event) {
      if (!visible || closed) { endComparison(); return; }
      if (comparison?.contains(event.target)) return;
      if (event.pointerType === 'touch' || event.buttons) { endComparison(); return; }
      pointer = {x:event.clientX, y:event.clientY};
      if (comparison && (comparison.contains(event.target) || contains(hoverEntry.hoverRect, pointer))) return;
      // Panel/region controls above an overlay must never trigger comparison underneath.
      const owned = event.target.closest?.('[data-inkport]');
      const entry = owned ? null : [...entries.values()].find(item => !item.box.hidden && contains(item.hoverRect, pointer));
      if (entry === hoverEntry) { positionHoverProgress(); return; }
      endComparison();
      if (entry) { hoverEntry = entry; showHoverProgress(); hoverTimer = setTimeout(() => startComparison(entry), HOVER_DELAY); }
    }
    function onPointerDown(event) { if (!comparison?.contains(event.target)) endComparison(); }
    function onPointerOut(event) { if (!event.relatedTarget) endComparison(); }
    function onKeyDown(event) { if (event.key === 'Escape') endComparison(); }
    function onScroll(event) {
      if (comparison?.contains(event.target)) return;
      endComparison(); schedule();
    }
    function onResize() { endComparison(); schedule(); }
    const observer = new ResizeObserver(schedule);
    const mutations = new MutationObserver(records => {
      if (records.some(record => {
        const element = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        return !element?.closest('[data-inkport]') && !(record.type === 'childList' && [...record.addedNodes, ...record.removedNodes].every(node => node.nodeType === 1 && node.matches('[data-inkport]')));
      })) schedule();
    });
    mutations.observe(document.documentElement, {subtree:true, childList:true, characterData:true, attributes:true});
    // Position can change without a resize (e.g. stylesheet animation or a sibling expanding).
    const positionTimer = setInterval(() => {
      if (!visible || closed) return;
      for (const entry of entries.values()) if (entry.position !== position(entry)) { endComparison(); schedule(); break; }
    }, 100);
    function position(entry) {
      const bounds = entry.segment.element.getBoundingClientRect();
      const range = (entry.segment.displayRange || entry.segment.range).getBoundingClientRect();
      return [bounds.top,bounds.left,bounds.width,bounds.height,range.top,range.left,range.width,range.height].join(',');
    }
    function schedule() { if (!closed && frame === null) frame = requestAnimationFrame(layout); }
    function background(box, color, alpha = opacity) {
      const rgb = color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
      const lightText = rgb?.length === 3 && (rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722) > 160;
      box.style.backgroundColor = `rgba(${lightText ? '23,33,37' : '248,245,236'},${alpha})`;
    }
    function layout() {
      frame = null; if (closed) return;
      if (hoverEntry && (!hoverEntry.segment.element.isConnected || hoverEntry.position !== position(hoverEntry))) endComparison();
      // Remove our extra height while measuring the original range, without changing any source node.
      for (const entry of entries.values()) { entry.spacer.style.height = '0px'; entry.spacer.style.setProperty('display', 'none', 'important'); }
      for (const entry of entries.values()) {
        const { segment, box, spacer, inline } = entry;
        const measured = (segment.displayRange || segment.range).getBoundingClientRect();
        const bounds = segment.element.getBoundingClientRect(), css = getComputedStyle(segment.element);
        const left = bounds.left + (parseFloat(css.borderLeftWidth) || 0) + (parseFloat(css.paddingLeft) || 0);
        const width = bounds.width - (parseFloat(css.borderLeftWidth) || 0) - (parseFloat(css.borderRightWidth) || 0) - (parseFloat(css.paddingLeft) || 0) - (parseFloat(css.paddingRight) || 0);
        const firstLine = Array.from((segment.displayRange || segment.range).getClientRects())[0];
        const lineGap = Math.max(0, (parseFloat(css.lineHeight) || 0) - (firstLine?.height || measured.height));
        const rect = {left, top: measured.top - lineGap / 2, width: Math.max(1, width), right: left + Math.max(1, width), height: measured.height + lineGap};
        box.hidden = !visible;
        spacer.hidden = !visible;
        box.style.setProperty('display', visible ? 'block' : 'none', 'important');
        spacer.style.setProperty('display', 'none', 'important');
        if (!visible) continue;
        for (const key of ['fontFamily','fontSize','lineHeight','textAlign','textIndent','direction','letterSpacing','color']) box.style[key] = css[key];
        background(box, css.color);
        for (const span of box.children) for (const key of ['font-family','font-size','line-height','letter-spacing','color']) span.style.setProperty(key, css.getPropertyValue(key), 'important');
        box.style.left = `${rect.left}px`; box.style.top = `${rect.top}px`; box.style.width = `${Math.max(1, rect.width)}px`;
        box.style.minHeight = `${rect.height}px`;
        const extra = Math.max(0, box.getBoundingClientRect().height - rect.height);
        spacer.style.setProperty('display', extra > .5 ? (inline ? 'inline-block' : 'block') : 'none', 'important');
        spacer.style.height = `${extra > .5 ? extra + (inline ? (parseFloat(css.lineHeight) || rect.height) : 0) : 0}px`;
        let clipTop = 0, right = innerWidth, bottom = innerHeight, clipLeft = 0;
        for (let ancestor = segment.element; ancestor; ancestor = ancestor.parentElement) {
          const css = getComputedStyle(ancestor); const bounds = ancestor.getBoundingClientRect();
          if (/(auto|scroll|hidden|clip)/.test(css.overflowY)) { clipTop = Math.max(clipTop, bounds.top); bottom = Math.min(bottom, bounds.bottom); }
          if (/(auto|scroll|hidden|clip)/.test(css.overflowX)) { clipLeft = Math.max(clipLeft, bounds.left); right = Math.min(right, bounds.right); }
        }
        const height = box.getBoundingClientRect().height;
        entry.hoverRect = {left:Math.max(rect.left, clipLeft), top:Math.max(rect.top, clipTop), right:Math.min(rect.right, right), bottom:Math.min(rect.top + height, bottom)};
        box.style.clipPath = `inset(${Math.max(0, clipTop - rect.top)}px ${Math.max(0, rect.right - right)}px ${Math.max(0, rect.top + height - bottom)}px ${Math.max(0, clipLeft - rect.left)}px)`;
      }
      for (const entry of entries.values()) entry.position = position(entry);
    }
    function renderRuns(box, segment, runs) {
      box.replaceChildren();
      for (const run of [...(segment.prefix || []), ...runs, ...(segment.suffix || [])]) {
        const span = document.createElement('span'); span.textContent = run.text;
        span.style.cssText = 'all:unset!important;display:inline!important;visibility:visible!important;opacity:1!important;color:inherit!important;font-family:inherit!important;font-size:inherit!important;line-height:inherit!important;letter-spacing:inherit!important;white-space:inherit!important;';
        span.style.setProperty('font-weight', run.marks.includes('bold') ? '700' : '400', 'important'); span.style.setProperty('font-style', run.marks.includes('italic') ? 'italic' : 'normal', 'important'); box.append(span);
      }
    }
    function add(record) {
      if (closed || entries.has(record.id)) return;
      const segment = segments.find(item => item.id === record.id); if (!segment) return;
      const box = document.createElement('div'), spacer = document.createElement('span');
      box.dataset.inkport = 'overlay'; spacer.dataset.inkport = 'spacer';
      box.style.cssText = 'all:initial;position:fixed;z-index:2147483644;box-sizing:border-box;display:block;pointer-events:none;white-space:pre-wrap;overflow-wrap:anywhere;color:#172125;';
      box.style.backgroundColor = `rgba(248,245,236,${opacity})`;
      renderRuns(box, segment, record.runs);
      spacer.style.cssText = 'display:none!important;width:0!important;vertical-align:top!important;box-sizing:border-box!important;height:0;margin:0!important;padding:0!important;border:0!important;pointer-events:none!important;';
      // A sibling spacer owns the expansion; source text, parents and snapshot identities stay intact.
      const last = (segment.displayRange || segment.range).endContainer;
      const inline = !segment.element.matches('p,h1,h2,h3,blockquote,li');
      let anchor = inline ? last : segment.element;
      while (inline && anchor.parentElement !== segment.element && anchor.parentElement && /^(inline|contents)/.test(getComputedStyle(anchor.parentElement).display || 'inline')) anchor = anchor.parentElement;
      anchor.parentNode.insertBefore(spacer, anchor.nextSibling); document.documentElement.append(box);
      entries.set(record.id, {segment, box, spacer, inline}); observer.observe(segment.element); observer.observe(document.body); schedule();
    }
    function update(record) {
      const entry = entries.get(record?.id);
      if (closed || !entry) return;
      renderRuns(entry.box, entry.segment, record.runs);
      endComparison(); schedule();
    }
    window.addEventListener('scroll', onScroll, true); window.addEventListener('resize', onResize);
    document.addEventListener('pointermove', onPointerMove, true);
    document.addEventListener('pointerout', onPointerOut, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('visibilitychange', endComparison);
    window.addEventListener('blur', endComparison);
    return { add, update, settings(options = {}) { endComparison(); if (typeof options.visible === 'boolean') visible = options.visible; if (Number.isFinite(options.opacity)) opacity = Math.max(.2, Math.min(1, options.opacity)); for (const {box, segment} of entries.values()) background(box, getComputedStyle(segment.element).color); schedule(); },
      close() { if (closed) return; closed = true; endComparison(); observer.disconnect(); mutations.disconnect(); clearInterval(positionTimer); if (frame !== null) cancelAnimationFrame(frame); window.removeEventListener('scroll', onScroll, true); window.removeEventListener('resize', onResize);
        document.removeEventListener('pointermove', onPointerMove, true); document.removeEventListener('pointerout', onPointerOut, true);
        document.removeEventListener('pointerdown', onPointerDown, true); document.removeEventListener('keydown', onKeyDown, true);
        document.removeEventListener('visibilitychange', endComparison); window.removeEventListener('blur', endComparison); for (const {box, spacer} of entries.values()) { box.remove(); spacer.remove(); } entries.clear(); }
    };
  };
})();
