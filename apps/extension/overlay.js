(() => {
  if (globalThis.InkportOverlay) return;
  globalThis.InkportOverlay = function createOverlay(segments) {
    const entries = new Map(); let closed = false, visible = true, opacity = .94, frame = null;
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
      for (const entry of entries.values()) if (entry.position !== position(entry)) { schedule(); break; }
    }, 100);
    function position(entry) {
      const bounds = entry.segment.element.getBoundingClientRect();
      const range = (entry.segment.displayRange || entry.segment.range).getBoundingClientRect();
      return [bounds.top,bounds.left,bounds.width,bounds.height,range.top,range.left,range.width,range.height].join(',');
    }
    function schedule() { if (!closed && frame === null) frame = requestAnimationFrame(layout); }
    function background(box, color) {
      const rgb = color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
      const lightText = rgb?.length === 3 && (rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722) > 160;
      box.style.backgroundColor = `rgba(${lightText ? '23,33,37' : '248,245,236'},${opacity})`;
    }
    function layout() {
      frame = null; if (closed) return;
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
        box.style.clipPath = `inset(${Math.max(0, clipTop - rect.top)}px ${Math.max(0, rect.right - right)}px ${Math.max(0, rect.top + height - bottom)}px ${Math.max(0, clipLeft - rect.left)}px)`;
      }
      for (const entry of entries.values()) entry.position = position(entry);
    }
    function add(record) {
      if (closed || entries.has(record.id)) return;
      const segment = segments.find(item => item.id === record.id); if (!segment) return;
      const box = document.createElement('div'), spacer = document.createElement('span');
      box.dataset.inkport = 'overlay'; spacer.dataset.inkport = 'spacer';
      box.style.cssText = 'all:initial;position:fixed;z-index:2147483644;box-sizing:border-box;display:block;pointer-events:none;white-space:pre-wrap;overflow-wrap:anywhere;color:#172125;';
      box.style.backgroundColor = `rgba(248,245,236,${opacity})`;
      for (const run of [...(segment.prefix || []), ...record.runs, ...(segment.suffix || [])]) {
        const span = document.createElement('span'); span.textContent = run.text;
        span.style.cssText = 'all:unset!important;display:inline!important;visibility:visible!important;opacity:1!important;color:inherit!important;font-family:inherit!important;font-size:inherit!important;line-height:inherit!important;letter-spacing:inherit!important;white-space:inherit!important;';
        span.style.setProperty('font-weight', run.marks.includes('bold') ? '700' : '400', 'important'); span.style.setProperty('font-style', run.marks.includes('italic') ? 'italic' : 'normal', 'important'); box.append(span);
      }
      spacer.style.cssText = 'display:none!important;width:0!important;vertical-align:top!important;box-sizing:border-box!important;height:0;margin:0!important;padding:0!important;border:0!important;pointer-events:none!important;';
      // A sibling spacer owns the expansion; source text, parents and snapshot identities stay intact.
      const last = (segment.displayRange || segment.range).endContainer;
      const inline = !segment.element.matches('p,h1,h2,h3,blockquote,li');
      let anchor = inline ? last : segment.element;
      while (inline && anchor.parentElement !== segment.element && anchor.parentElement && /^(inline|contents)/.test(getComputedStyle(anchor.parentElement).display || 'inline')) anchor = anchor.parentElement;
      anchor.parentNode.insertBefore(spacer, anchor.nextSibling); document.documentElement.append(box);
      entries.set(record.id, {segment, box, spacer, inline}); observer.observe(segment.element); observer.observe(document.body); schedule();
    }
    window.addEventListener('scroll', schedule, true); window.addEventListener('resize', schedule);
    return { add, settings(options = {}) { if (typeof options.visible === 'boolean') visible = options.visible; if (Number.isFinite(options.opacity)) opacity = Math.max(.2, Math.min(1, options.opacity)); for (const {box, segment} of entries.values()) background(box, getComputedStyle(segment.element).color); schedule(); },
      close() { if (closed) return; closed = true; observer.disconnect(); mutations.disconnect(); clearInterval(positionTimer); if (frame !== null) cancelAnimationFrame(frame); window.removeEventListener('scroll', schedule, true); window.removeEventListener('resize', schedule); for (const {box, spacer} of entries.values()) { box.remove(); spacer.remove(); } entries.clear(); }
    };
  };
})();
