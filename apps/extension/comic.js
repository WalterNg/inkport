(() => {
  if (globalThis.InkportComic) return;

  const MAX_SLICE_WIDTH = 1024;
  const SLICE_THRESHOLD_HEIGHT = 2000;
  const SLICE_TARGET_HEIGHT = 1600;
  const SLICE_OVERLAP = 150;
  const ANALYSIS_WIDTH = 420;
  const MIN_FONT_PX = 10.5;
  const MAX_DIALOGUE_FONT_PX = 16.5;
  const MAX_SHOUT_FONT_PX = 18.5;
  const HOVER_DELAY = 1400;

  let fontInjected = false;
  function ensureComicFonts() {
    if (fontInjected || typeof document === 'undefined') return;
    const base = globalThis.chrome?.runtime?.getURL?.('assets/fonts/');
    if (!base) return;
    fontInjected = true;
    const style = document.createElement('style');
    style.dataset.inkport = 'comic-fonts';
    style.textContent = `
      @font-face{font-family:'InkportHand';font-style:normal;font-weight:400 700;font-display:swap;src:url('${base}PatrickHand-Regular.ttf') format('truetype')}
      @font-face{font-family:'InkportComic';font-style:normal;font-weight:400;font-display:swap;src:url('${base}BeVietnamPro-Regular.ttf') format('truetype')}
      @font-face{font-family:'InkportComic';font-style:normal;font-weight:500;font-display:swap;src:url('${base}BeVietnamPro-Medium.ttf') format('truetype')}
      @font-face{font-family:'InkportComic';font-style:normal;font-weight:600 900;font-display:swap;src:url('${base}BeVietnamPro-SemiBold.ttf') format('truetype')}
    `;
    (document.head || document.documentElement).append(style);
  }

  const LAZY_ATTRS = ['data-src', 'data-lazy-src', 'data-original', 'data-url', 'data-img', 'data-image'];
  const SPINNER_RE = /(?:loading|spinner|placeholder|blank|spacer|pixel|1x1|avatar|logo|icon)[^/]*\.(?:gif|svg|png)$/i;

  function getLazyImageUrl(el) {
    if (!el || el.tagName !== 'IMG') return '';
    for (const attr of LAZY_ATTRS) {
      const val = (el.getAttribute(attr) || '').trim();
      if (/^https?:\/\//i.test(val) && !SPINNER_RE.test(val)) return val;
    }
    const src = (el.currentSrc || el.getAttribute('src') || '').trim();
    if (/^https?:\/\//i.test(src) && !SPINNER_RE.test(src)) return src;
    return '';
  }

  function isNotHidden(el) {
    if (!el || !el.isConnected) return false;
    const css = getComputedStyle(el);
    return css.display !== 'none' && css.visibility !== 'hidden' && parseFloat(css.opacity) > 0.05;
  }

  function isVisibleElement(el) {
    if (!isNotHidden(el)) return false;
    const rect = el.getBoundingClientRect();
    return rect.width >= 180 && rect.height >= 150;
  }

  function isExcludedContainer(el) {
    return Boolean(el.closest('[data-inkport], header, footer, nav, aside, [role="navigation"], [role="banner"]'));
  }

  function detectComicImages(root = document) {
    const allMedia = [...root.querySelectorAll('img, canvas')];
    const sized = allMedia.filter(el => {
      if (isExcludedContainer(el)) return false;
      if (!isVisibleElement(el)) return false;
      const rect = el.getBoundingClientRect();
      const ratio = rect.width / Math.max(1, rect.height);
      if (ratio < 0.02 || ratio > 4.2) return false;
      if (el.tagName === 'IMG') {
        if (el.complete && el.naturalWidth > 0 && (el.naturalWidth < 200 || el.naturalHeight < 160)) return false;
      }
      return true;
    });

    const candidateSet = new Set(sized);
    // Include unloaded lazy-loaded sibling <img> elements inside the same chapter container(s)
    if (sized.length > 0) {
      const containerCounts = new Map();
      for (const el of sized) {
        let ancestor = el.parentElement;
        for (let depth = 0; depth < 3 && ancestor && ancestor !== root.body && ancestor !== root.documentElement; depth++) {
          containerCounts.set(ancestor, (containerCounts.get(ancestor) || 0) + 1);
          ancestor = ancestor.parentElement;
        }
      }
      const chapterContainers = [...containerCounts.entries()]
        .filter(([, count]) => count >= Math.min(2, sized.length))
        .map(([node]) => node);
      if (!chapterContainers.length && sized[0].parentElement && sized[0].parentElement !== root.body) {
        chapterContainers.push(sized[0].parentElement);
      }
      for (const container of chapterContainers) {
        for (const img of container.querySelectorAll('img')) {
          if (candidateSet.has(img) || isExcludedContainer(img) || !isNotHidden(img)) continue;
          if (img.complete && img.naturalWidth > 0 && (img.naturalWidth < 200 || img.naturalHeight < 160)) continue;
          if (getLazyImageUrl(img)) candidateSet.add(img);
        }
      }
    }

    const candidates = [...candidateSet];
    candidates.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      if (ra.height > 10 && rb.height > 10) {
        const topDiff = (ra.top + window.scrollY) - (rb.top + window.scrollY);
        if (Math.abs(topDiff) > 24) return topDiff;
        return (ra.left + window.scrollX) - (rb.left + window.scrollX);
      }
      const pos = a.compareDocumentPosition(b);
      if (pos & 4) return -1;
      if (pos & 2) return 1;
      return 0;
    });

    return candidates.map((element, index) => ({
      id: `c${index + 1}`,
      index,
      element
    }));
  }

  function isImageLoaded(element) {
    if (!element || !element.isConnected) return false;
    if (element.tagName === 'CANVAS') return element.width > 0 && element.height > 0;
    if (element.tagName === 'IMG') {
      if (element.complete && element.naturalWidth > 0 && element.naturalHeight > 0) return true;
      return Boolean(getLazyImageUrl(element));
    }
    return false;
  }

  /**
   * Sliding-window viewport-first page planner (Option 3):
   * - Short chapters (<= shortChapterMax): translate all pages prioritized by viewport.
   * - Long chapters: translate pages within [anchor - 1 .. anchor + lookahead] around the reader's
   *   current viewport position, pausing smoothly to wait for scroll when the window is caught up.
   */
  function pickNextComicPage(pages, { done = new Set(), inFlight = new Set(), skip = new Set(), lookahead = 4, shortChapterMax = 8, scoreFn = computeViewportScore, loadedFn = isImageLoaded } = {}) {
    let remainingCount = 0;
    let pendingCount = 0;
    let anchorIdx = 0;
    let anchorScore = Infinity;

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      if (!page?.element?.isConnected) continue;
      const score = scoreFn(page.element);
      if (score < anchorScore) { anchorScore = score; anchorIdx = i; }
      if (!done.has(i)) {
        remainingCount++;
        if (!inFlight.has(i) && !skip.has(i) && !loadedFn(page.element)) pendingCount++;
      }
    }

    if (remainingCount === 0) {
      return { nextPageIndex: -1, waitingForScroll: false, remainingCount: 0, pendingCount: 0, anchorIdx };
    }

    if (pages.length <= shortChapterMax) {
      let bestIdx = -1, bestScore = Infinity;
      for (let i = 0; i < pages.length; i++) {
        if (done.has(i) || inFlight.has(i) || skip.has(i)) continue;
        const page = pages[i];
        if (!page?.element?.isConnected || !loadedFn(page.element)) continue;
        const score = scoreFn(page.element);
        if (score < bestScore) { bestScore = score; bestIdx = i; }
      }
      return { nextPageIndex: bestIdx, waitingForScroll: false, remainingCount, pendingCount, anchorIdx };
    }

    // Long chapter: prefer anchor, then +1..+lookahead below, then -1 above
    const order = [anchorIdx];
    for (let offset = 1; offset <= lookahead; offset++) {
      if (anchorIdx + offset < pages.length) order.push(anchorIdx + offset);
    }
    if (anchorIdx - 1 >= 0) order.push(anchorIdx - 1);

    for (const idx of order) {
      if (done.has(idx) || inFlight.has(idx) || skip.has(idx)) continue;
      const page = pages[idx];
      if (!page?.element?.isConnected || !loadedFn(page.element)) continue;
      return { nextPageIndex: idx, waitingForScroll: false, remainingCount, pendingCount, anchorIdx };
    }

    // All loaded pages in the active window are done or in flight; wait for user to scroll!
    return { nextPageIndex: -1, waitingForScroll: true, remainingCount, pendingCount, anchorIdx };
  }

  function computeViewportScore(element) {
    const rect = element.getBoundingClientRect();
    const vh = Math.max(1, window.innerHeight || 800);
    const visibleTop = Math.max(0, rect.top);
    const visibleBottom = Math.min(vh, rect.bottom);
    const visibleOverlap = Math.max(0, visibleBottom - visibleTop);
    if (visibleOverlap > 40) {
      // Currently in viewport: highest priority (negative score = higher priority)
      return -10000 - visibleOverlap + Math.abs((rect.top + rect.bottom) / 2 - vh / 2) * 0.1;
    }
    if (rect.top >= vh) {
      // Below viewport: prefer pages immediately below so scrolling feels instant
      return rect.top - vh;
    }
    // Above viewport: lower priority than pages ahead of the reader
    return 50000 + (0 - rect.bottom);
  }

  function computeSlices(width, height) {
    if (width <= 0 || height <= 0) return [];
    const scale = width > MAX_SLICE_WIDTH ? MAX_SLICE_WIDTH / width : 1;
    const scaledW = Math.max(1, Math.round(width * scale));
    const scaledH = Math.max(1, Math.round(height * scale));
    if (scaledH <= SLICE_THRESHOLD_HEIGHT) {
      return [{
        sliceIndex: 0,
        srcY: 0,
        srcH: height,
        dstW: scaledW,
        dstH: scaledH,
        yOffsetRatio: 0,
        heightRatio: 1
      }];
    }
    const slices = [];
    const step = SLICE_TARGET_HEIGHT - SLICE_OVERLAP;
    let y = 0;
    let idx = 0;
    while (y < scaledH) {
      const remaining = scaledH - y;
      const dstH = remaining <= SLICE_TARGET_HEIGHT + SLICE_OVERLAP ? remaining : SLICE_TARGET_HEIGHT;
      const srcY = (y / scaledH) * height;
      const srcH = (dstH / scaledH) * height;
      slices.push({
        sliceIndex: idx++,
        srcY,
        srcH,
        dstW: scaledW,
        dstH: Math.max(1, Math.round(dstH)),
        yOffsetRatio: y / scaledH,
        heightRatio: dstH / scaledH
      });
      if (y + dstH >= scaledH) break;
      y += step;
    }
    return slices;
  }

  /**
   * Fast pure-JS speech-bubble candidate detector on a slice canvas.
   * Combines (1) enclosed white-bubble flood-fill with (2) light-background text-cluster detection
   * so bubbles with faint borders, open sides, or cut across webtoon image seams are never missed.
   */
  function detectCandidateBubblesFromRgba(rgba, w, h) {
    const total = w * h;
    if (total < 1600) return [];
    const lum = new Uint8Array(total);
    const bright = new Uint8Array(total);
    for (let i = 0, p = 0; i < total; i++, p += 4) {
      const l = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
      lum[i] = l;
      // 228 prevents thin anti-aliased gray bubble outlines from leaking into white webtoon margins
      if (l >= 228) bright[i] = 1;
    }

    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    const rawBoxes = [];

    // Pass 1: Enclosed bright bubbles (ideal for manga panels and outlined speech bubbles)
    for (let start = 0; start < total; start++) {
      if (!bright[start] || visited[start]) continue;
      let head = 0, tail = 0;
      queue[tail++] = start;
      visited[start] = 1;
      let minX = w, minY = h, maxX = 0, maxY = 0, area = 0;
      let touchesBorder = false;

      while (head < tail) {
        const idx = queue[head++];
        const x = idx % w;
        const y = (idx - x) / w;
        area++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (x <= 1 || y <= 1 || x >= w - 2 || y >= h - 2) touchesBorder = true;

        if (x > 0) { const n = idx - 1; if (bright[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; } }
        if (x + 1 < w) { const n = idx + 1; if (bright[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; } }
        if (y > 0) { const n = idx - w; if (bright[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; } }
        if (y + 1 < h) { const n = idx + w; if (bright[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; } }
      }

      if (touchesBorder) continue;
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw < 22 || bh < 18) continue;
      if (bw > w * 0.88 || bh > h * 0.78) continue;
      const boxArea = bw * bh;
      if (boxArea < total * 0.0022 || boxArea > total * 0.5) continue;
      const fillRatio = area / boxArea;
      if (fillRatio < 0.25) continue;

      const ix1 = minX + Math.max(2, Math.floor(bw * 0.09));
      const iy1 = minY + Math.max(2, Math.floor(bh * 0.09));
      const ix2 = maxX - Math.max(2, Math.floor(bw * 0.09));
      const iy2 = maxY - Math.max(2, Math.floor(bh * 0.09));
      if (ix2 <= ix1 || iy2 <= iy1) continue;

      let darkCount = 0, interiorTotal = 0, transitions = 0;
      for (let y = iy1; y <= iy2; y++) {
        let prevDark = false;
        const row = y * w;
        for (let x = ix1; x <= ix2; x++) {
          const isDark = lum[row + x] < 170;
          interiorTotal++;
          if (isDark) darkCount++;
          if (isDark !== prevDark) { transitions++; prevDark = isDark; }
        }
      }
      const darkRatio = darkCount / Math.max(1, interiorTotal);
      if (darkRatio < 0.012 || darkRatio > 0.62 || transitions < 8) continue;

      const insetX = Math.max(1, Math.round(bw * 0.025));
      const insetY = Math.max(1, Math.round(bh * 0.025));
      const y1 = Math.max(0, Math.round(((minY + insetY) / h) * 1000));
      const x1 = Math.max(0, Math.round(((minX + insetX) / w) * 1000));
      const y2 = Math.min(1000, Math.round(((maxY - insetY) / h) * 1000));
      const x2 = Math.min(1000, Math.round(((maxX - insetX) / w) * 1000));
      if (y2 - y1 < 12 || x2 - x1 < 12) continue;

      rawBoxes.push({
        bbox: [y1, x1, y2, x2],
        shape: fillRatio >= 0.78 ? 'rect' : 'oval',
        bgColor: '#ffffff',
        area: (y2 - y1) * (x2 - x1),
        priority: 2
      });
    }

    // Pass 2: Light-background text-cluster grid detector for borderless, faint-border, or seam-cut webtoon bubbles
    const cell = 8;
    const gw = Math.ceil(w / cell);
    const gh = Math.ceil(h / cell);
    const textCell = new Uint8Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) {
      const py1 = gy * cell, py2 = Math.min(h, py1 + cell);
      for (let gx = 0; gx < gw; gx++) {
        const px1 = gx * cell, px2 = Math.min(w, px1 + cell);
        let bCount = 0, dCount = 0, cTotal = 0, multiTransRows = 0;
        for (let y = py1; y < py2; y++) {
          const row = y * w;
          let prev = lum[row + px1] < 165;
          let rowTrans = 0;
          for (let x = px1; x < px2; x++) {
            const v = lum[row + x];
            cTotal++;
            if (v >= 220) bCount++;
            const isD = v < 165;
            if (isD) dCount++;
            if (isD !== prev) { rowTrans++; prev = isD; }
          }
          // Real text strokes cross white->dark->white (>= 2 transitions/row), unlike straight panel borders (<= 1).
          if (rowTrans >= 2) multiTransRows++;
        }
        if (cTotal > 0 && bCount / cTotal >= 0.35 && dCount / cTotal >= 0.05 && dCount / cTotal <= 0.65 && multiTransRows >= 2) {
          textCell[gy * gw + gx] = 1;
        }
      }
    }

    // Dilate by 1 cell horizontally/vertically to connect words & lines inside the same bubble
    const dilated = new Uint8Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        if (!textCell[gy * gw + gx]) continue;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = gy + dy; if (ny < 0 || ny >= gh) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = gx + dx; if (nx < 0 || nx >= gw) continue;
            dilated[ny * gw + nx] = 1;
          }
        }
      }
    }

    const gVisited = new Uint8Array(gw * gh);
    const gQueue = new Int32Array(gw * gh);
    for (let i = 0; i < gw * gh; i++) {
      if (!dilated[i] || gVisited[i]) continue;
      let head = 0, tail = 0;
      gQueue[tail++] = i; gVisited[i] = 1;
      let minGx = gw, minGy = gh, maxGx = 0, maxGy = 0, rawCells = 0;
      while (head < tail) {
        const cur = gQueue[head++];
        const gx = cur % gw, gy = (cur - gx) / gw;
        if (textCell[cur]) {
          rawCells++;
          if (gx < minGx) minGx = gx;
          if (gx > maxGx) maxGx = gx;
          if (gy < minGy) minGy = gy;
          if (gy > maxGy) maxGy = gy;
        }
        if (gx > 0 && dilated[cur - 1] && !gVisited[cur - 1]) { gVisited[cur - 1] = 1; gQueue[tail++] = cur - 1; }
        if (gx + 1 < gw && dilated[cur + 1] && !gVisited[cur + 1]) { gVisited[cur + 1] = 1; gQueue[tail++] = cur + 1; }
        if (gy > 0 && dilated[cur - gw] && !gVisited[cur - gw]) { gVisited[cur - gw] = 1; gQueue[tail++] = cur - gw; }
        if (gy + 1 < gh && dilated[cur + gw] && !gVisited[cur + gw]) { gVisited[cur + gw] = 1; gQueue[tail++] = cur + gw; }
      }
      if (rawCells < 4 || maxGx < minGx || maxGy < minGy) continue;
      const bw = (maxGx - minGx + 1) * cell;
      const bh = (maxGy - minGy + 1) * cell;
      if (bw < 28 || bh < 16 || bw > w * 0.88 || bh > h * 0.72) continue;
      const padPx = cell;
      const py1 = Math.max(0, minGy * cell - padPx);
      const px1 = Math.max(0, minGx * cell - padPx);
      const py2 = Math.min(h, (maxGy + 1) * cell + padPx);
      const px2 = Math.min(w, (maxGx + 1) * cell + padPx);
      const y1 = Math.round((py1 / h) * 1000);
      const x1 = Math.round((px1 / w) * 1000);
      const y2 = Math.round((py2 / h) * 1000);
      const x2 = Math.round((px2 / w) * 1000);
      if (y2 - y1 < 14 || x2 - x1 < 14) continue;

      rawBoxes.push({
        bbox: [y1, x1, y2, x2],
        shape: 'oval',
        bgColor: '#ffffff',
        area: (y2 - y1) * (x2 - x1),
        priority: 1
      });
    }

    // Prefer enclosed-bubble boxes (priority 2), then larger boxes; drop heavily overlapping duplicates
    rawBoxes.sort((a, b) => (b.priority - a.priority) || (b.area - a.area));
    const merged = [];
    for (const box of rawBoxes) {
      const covered = merged.some(parent => {
        const iy1 = Math.max(parent.bbox[0], box.bbox[0]);
        const ix1 = Math.max(parent.bbox[1], box.bbox[1]);
        const iy2 = Math.min(parent.bbox[2], box.bbox[2]);
        const ix2 = Math.min(parent.bbox[3], box.bbox[3]);
        const inter = Math.max(0, iy2 - iy1) * Math.max(0, ix2 - ix1);
        const minArea = Math.max(1, Math.min(box.area, parent.area));
        return inter / minArea > 0.55;
      });
      if (!covered) merged.push(box);
    }

    merged.sort((a, b) => {
      const bandA = Math.floor(a.bbox[0] / 80);
      const bandB = Math.floor(b.bbox[0] / 80);
      if (bandA !== bandB) return bandA - bandB;
      return a.bbox[1] - b.bbox[1];
    });

    return merged.slice(0, 36).map((item, idx) => ({
      id: idx + 1,
      bbox: item.bbox,
      shape: item.shape,
      bgColor: item.bgColor
    }));
  }

  function detectCandidateBubbles(canvas) {
    if (!canvas || !canvas.width || !canvas.height) return [];
    try {
      const scale = canvas.width > ANALYSIS_WIDTH ? ANALYSIS_WIDTH / canvas.width : 1;
      const aw = Math.max(1, Math.round(canvas.width * scale));
      const ah = Math.max(1, Math.round(canvas.height * scale));
      const work = document.createElement('canvas');
      work.width = aw;
      work.height = ah;
      const ctx = work.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(canvas, 0, 0, aw, ah);
      const { data } = ctx.getImageData(0, 0, aw, ah);
      return detectCandidateBubblesFromRgba(data, aw, ah);
    } catch {
      return [];
    }
  }

  function annotateSetOfMark(canvas, candidates) {
    if (!candidates || !candidates.length) return canvas.toDataURL('image/jpeg', 0.8);
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    const ctx = out.getContext('2d');
    ctx.drawImage(canvas, 0, 0);

    const palette = ['#e11d48', '#2563eb', '#059669', '#d97706', '#7c3aed'];
    const lineW = Math.max(2, Math.round(out.width / 420));
    const fontSize = Math.max(13, Math.round(out.width / 58));
    ctx.font = `700 ${fontSize}px sans-serif`;
    ctx.textBaseline = 'top';

    for (const cand of candidates) {
      const color = palette[(cand.id - 1) % palette.length];
      const [y1, x1, y2, x2] = cand.bbox;
      const px = Math.round((x1 / 1000) * out.width);
      const py = Math.round((y1 / 1000) * out.height);
      const pw = Math.max(10, Math.round(((x2 - x1) / 1000) * out.width));
      const ph = Math.max(10, Math.round(((y2 - y1) / 1000) * out.height));

      ctx.strokeStyle = color;
      ctx.lineWidth = lineW;
      ctx.strokeRect(px, py, pw, ph);

      const label = `#${cand.id}`;
      const tw = ctx.measureText(label).width;
      const badgeW = tw + 8;
      const badgeH = fontSize + 5;
      const bx = Math.max(0, Math.min(out.width - badgeW, px));
      const by = py >= badgeH ? py - badgeH : py;
      ctx.fillStyle = color;
      ctx.fillRect(bx, by, badgeW, badgeH);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, bx + 4, by + 2);
    }

    return out.toDataURL('image/jpeg', 0.8);
  }

  function drawSlicesFromSource(source, width, height) {
    const plan = computeSlices(width, height);
    const results = [];
    for (const slice of plan) {
      const canvas = document.createElement('canvas');
      canvas.width = slice.dstW;
      canvas.height = slice.dstH;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(source, 0, slice.srcY, width, slice.srcH, 0, 0, slice.dstW, slice.dstH);
      const candidates = detectCandidateBubbles(canvas);
      const dataUrl = annotateSetOfMark(canvas, candidates);
      results.push({
        sliceIndex: slice.sliceIndex,
        yOffsetRatio: slice.yOffsetRatio,
        heightRatio: slice.heightRatio,
        dataUrl,
        candidates,
        canvas
      });
    }
    return results;
  }

  async function tryAnonymousImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = setTimeout(() => reject(new Error('timeout')), 6000);
      img.onload = () => { clearTimeout(timer); resolve(img); };
      img.onerror = () => { clearTimeout(timer); reject(new Error('cors')); };
      img.src = src;
    });
  }

  async function extractSlicesFromDataUrl(dataUrl) {
    await new Promise(resolve => setTimeout(resolve, 0));
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không giải mã được ảnh truyện đã tải.'));
      el.src = dataUrl;
    });
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('Ảnh truyện không có kích thước hợp lệ.');
    return drawSlicesFromSource(img, img.naturalWidth, img.naturalHeight);
  }

  async function extractImageSlices(element) {
    // Yield once before heavy canvas pixel work so active scrolling stays smooth
    await new Promise(resolve => setTimeout(resolve, 0));
    if (element.tagName === 'CANVAS') {
      try {
        return { ok: true, slices: drawSlicesFromSource(element, element.width, element.height) };
      } catch {
        return { ok: false, corsBlocked: true };
      }
    }
    if (element.tagName === 'IMG') {
      if (!element.complete || !element.naturalWidth) {
        const lazyUrl = getLazyImageUrl(element);
        if (lazyUrl) return { ok: false, corsBlocked: true, src: lazyUrl };
        return { ok: false, notLoaded: true };
      }
      const w = element.naturalWidth;
      const h = element.naturalHeight;
      try {
        return { ok: true, slices: drawSlicesFromSource(element, w, h) };
      } catch {
        const src = getLazyImageUrl(element) || element.currentSrc || element.src;
        if (src && /^https?:\/\//.test(src)) {
          try {
            const anon = await tryAnonymousImage(src);
            return { ok: true, slices: drawSlicesFromSource(anon, anon.naturalWidth, anon.naturalHeight) };
          } catch {}
        }
        return { ok: false, corsBlocked: true, src };
      }
    }
    return { ok: false, error: 'Phần tử không phải ảnh.' };
  }

  function mapSliceBubbleToImage(bubble, slice) {
    const [y1, x1, y2, x2] = bubble.bbox;
    const fullY1 = Math.max(0, Math.min(1000, Math.round((slice.yOffsetRatio + (y1 / 1000) * slice.heightRatio) * 1000)));
    const fullY2 = Math.max(fullY1 + 8, Math.min(1000, Math.round((slice.yOffsetRatio + (y2 / 1000) * slice.heightRatio) * 1000)));
    return {
      ...bubble,
      bbox: [fullY1, x1, fullY2, x2],
      _sliceEdgeDist: Math.min(y1, 1000 - y2)
    };
  }

  function bboxIoU(a, b) {
    const interY1 = Math.max(a[0], b[0]);
    const interX1 = Math.max(a[1], b[1]);
    const interY2 = Math.min(a[2], b[2]);
    const interX2 = Math.min(a[3], b[3]);
    const interW = Math.max(0, interX2 - interX1);
    const interH = Math.max(0, interY2 - interY1);
    const inter = interW * interH;
    if (!inter) return 0;
    const areaA = Math.max(1, (a[2] - a[0]) * (a[3] - a[1]));
    const areaB = Math.max(1, (b[2] - b[0]) * (b[3] - b[1]));
    return inter / (areaA + areaB - inter);
  }

  function deduplicateBubbles(bubbles) {
    const kept = [];
    for (const bubble of bubbles) {
      const dupIdx = kept.findIndex(existing => bboxIoU(existing.bbox, bubble.bbox) > 0.35);
      if (dupIdx === -1) {
        kept.push(bubble);
      } else {
        const existing = kept[dupIdx];
        const scoreNew = (bubble._sliceEdgeDist ?? 500) + (bubble.translation?.length || 0) * 0.2;
        const scoreOld = (existing._sliceEdgeDist ?? 500) + (existing.translation?.length || 0) * 0.2;
        if (scoreNew > scoreOld) kept[dupIdx] = bubble;
      }
    }
    return kept.map(({ _sliceEdgeDist, ...clean }) => clean);
  }

  function sampleBubbleBgColor(canvas, bbox, fallbackHex) {
    if (!canvas) return fallbackHex;
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const [y1, x1, y2, x2] = bbox;
      const px1 = Math.max(0, Math.min(canvas.width - 1, Math.round((x1 / 1000) * canvas.width)));
      const py1 = Math.max(0, Math.min(canvas.height - 1, Math.round((y1 / 1000) * canvas.height)));
      const px2 = Math.max(px1 + 1, Math.min(canvas.width, Math.round((x2 / 1000) * canvas.width)));
      const py2 = Math.max(py1 + 1, Math.min(canvas.height, Math.round((y2 / 1000) * canvas.height)));
      const w = px2 - px1, h = py2 - py1;
      if (w < 4 || h < 4) return fallbackHex;
      const data = ctx.getImageData(px1, py1, w, h).data;
      const samples = [];
      const insetX = Math.max(1, Math.floor(w * 0.08));
      const insetY = Math.max(1, Math.floor(h * 0.08));
      const push = (x, y) => {
        const idx = (y * w + x) * 4;
        samples.push([data[idx], data[idx + 1], data[idx + 2]]);
      };
      const stepX = Math.max(1, Math.floor(w / 10));
      const stepY = Math.max(1, Math.floor(h / 10));
      for (let x = insetX; x < w - insetX; x += stepX) { push(x, insetY); push(x, h - 1 - insetY); }
      for (let y = insetY; y < h - insetY; y += stepY) { push(insetX, y); push(w - 1 - insetX, y); }
      if (!samples.length) return fallbackHex;
      samples.sort((a, b) => (a[0] * 0.299 + a[1] * 0.587 + a[2] * 0.114) - (b[0] * 0.299 + b[1] * 0.587 + b[2] * 0.114));
      const pick = samples[Math.floor(samples.length * 0.72)];
      const toHex = n => n.toString(16).padStart(2, '0');
      return `#${toHex(pick[0])}${toHex(pick[1])}${toHex(pick[2])}`;
    } catch {
      return fallbackHex;
    }
  }

  function hexToRgb(hex) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [255, 255, 255];
  }

  function luminance(rgb) {
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  }

  function ensureReadableTextColor(textHex, bgHex) {
    const bgLum = luminance(hexToRgb(bgHex));
    const fgLum = luminance(hexToRgb(textHex));
    if (Math.abs(bgLum - fgLum) >= 85) return textHex;
    return bgLum > 140 ? '#111111' : '#f8f8f8';
  }

  function fontStackFor(kind) {
    if (kind === 'narration') return "'InkportComic', 'Be Vietnam Pro', 'Georgia', serif";
    if (kind === 'shout') return "'InkportComic', 'Be Vietnam Pro', 'Arial Black', sans-serif";
    return "'InkportHand', 'Patrick Hand', 'Mali', 'InkportComic', 'Be Vietnam Pro', sans-serif";
  }

  function borderRadiusFor(shape, kind) {
    if (shape === 'rect' || kind === 'narration') return '4px';
    if (shape === 'jagged' || kind === 'shout') return '16%';
    if (shape === 'cloud' || kind === 'thought') return '44%';
    return '38%';
  }

  /**
   * Paints a clean, contour-following mask onto `maskCanvas` for a single bubble (preserving
   * the artist's black bubble outline and speech tail) and returns the inscribed "belly"
   * textBox [y1, x1, y2, x2] (0..1000) so translated text sits centered in the widest part.
   */
  function paintCleanBubbleMask(maskCanvas, srcCanvas, bbox, bgColor, shape, kind) {
    if (!maskCanvas || !srcCanvas) return { masked: false, textBox: bbox };
    try {
      const cw = srcCanvas.width, ch = srcCanvas.height;
      const [y1, x1, y2, x2] = bbox;
      const px1 = Math.max(0, Math.floor((x1 / 1000) * cw));
      const py1 = Math.max(0, Math.floor((y1 / 1000) * ch));
      const px2 = Math.min(cw, Math.ceil((x2 / 1000) * cw));
      const py2 = Math.min(ch, Math.ceil((y2 / 1000) * ch));
      const rw = px2 - px1, rh = py2 - py1;
      if (rw < 12 || rh < 12) return { masked: false, textBox: bbox };

      const mCtx = maskCanvas.getContext('2d');
      const bgRgb = hexToRgb(bgColor);
      const isLightBubble = luminance(bgRgb) >= 145;

      if (!isLightBubble || shape === 'rect' || kind === 'narration') {
        mCtx.save();
        mCtx.fillStyle = bgColor;
        const inset = Math.max(1, Math.round(Math.min(rw, rh) * 0.03));
        mCtx.beginPath();
        mCtx.roundRect?.(px1 + inset, py1 + inset, Math.max(2, rw - inset * 2), Math.max(2, rh - inset * 2), shape === 'rect' || kind === 'narration' ? 3 : 10);
        if (!mCtx.roundRect) mCtx.rect(px1 + inset, py1 + inset, Math.max(2, rw - inset * 2), Math.max(2, rh - inset * 2));
        mCtx.fill();
        mCtx.restore();
        return { masked: true, textBox: bbox };
      }

      const sCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
      const data = sCtx.getImageData(px1, py1, rw, rh).data;
      const rowMin = new Int32Array(rh).fill(-1);
      const rowMax = new Int32Array(rh).fill(-1);
      let fullWidthRows = 0, validRows = 0, maxSpan = 0;

      for (let y = 0; y < rh; y++) {
        let lo = -1, hi = -1;
        const rowOff = y * rw * 4;
        for (let x = 0; x < rw; x++) {
          const p = rowOff + x * 4;
          const l = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
          if (l >= 210) {
            if (lo === -1) lo = x;
            hi = x;
          }
        }
        if (lo !== -1 && hi - lo >= 6) {
          rowMin[y] = lo;
          rowMax[y] = hi;
          validRows++;
          const span = hi - lo + 1;
          if (span > maxSpan) maxSpan = span;
          if (span >= rw * 0.94) fullWidthRows++;
        }
      }

      // If almost every row is pure white edge-to-edge (borderless webtoon gutter), use a soft feathered ellipse
      if (validRows < rh * 0.35 || fullWidthRows >= validRows * 0.85) {
        mCtx.save();
        mCtx.fillStyle = bgColor;
        mCtx.shadowColor = bgColor;
        mCtx.shadowBlur = Math.max(4, Math.round(Math.min(rw, rh) * 0.06));
        mCtx.beginPath();
        mCtx.ellipse(px1 + rw / 2, py1 + rh / 2, Math.max(4, rw * 0.48), Math.max(4, rh * 0.48), 0, 0, Math.PI * 2);
        mCtx.fill();
        mCtx.restore();
        return { masked: true, textBox: bbox };
      }

      // Paint exact eroded interior row spans so black hand-drawn outlines & tails stay razor-sharp!
      const erodeX = Math.max(2, Math.round(rw * 0.025));
      const erodeY = Math.max(2, Math.round(rh * 0.025));
      mCtx.save();
      mCtx.fillStyle = bgColor;
      for (let y = erodeY; y < rh - erodeY; y++) {
        if (rowMin[y] === -1) continue;
        const xStart = rowMin[y] + erodeX;
        const xEnd = rowMax[y] - erodeX;
        if (xEnd > xStart) {
          mCtx.fillRect(px1 + xStart, py1 + y, xEnd - xStart + 1, 1);
        }
      }
      mCtx.restore();

      // Compute the widest central "belly" box, trimming off narrow pointed speech tails
      let bellyTop = -1, bellyBottom = -1;
      const bellyLefts = [], bellyRights = [];
      const minBellySpan = maxSpan * 0.54;
      for (let y = erodeY; y < rh - erodeY; y++) {
        if (rowMin[y] === -1) continue;
        const span = rowMax[y] - rowMin[y] + 1;
        if (span >= minBellySpan) {
          if (bellyTop === -1) bellyTop = y;
          bellyBottom = y;
          bellyLefts.push(rowMin[y] + erodeX);
          bellyRights.push(rowMax[y] - erodeX);
        }
      }

      if (bellyTop !== -1 && bellyBottom - bellyTop >= rh * 0.42 && bellyLefts.length >= 4) {
        bellyLefts.sort((a, b) => a - b);
        bellyRights.sort((a, b) => a - b);
        const safeL = bellyLefts[Math.floor(bellyLefts.length * 0.25)];
        const safeR = bellyRights[Math.floor(bellyRights.length * 0.75)];
        if (safeR - safeL >= rw * 0.42) {
          const ty1 = Math.round(((py1 + bellyTop) / ch) * 1000);
          const tx1 = Math.round(((px1 + safeL) / cw) * 1000);
          const ty2 = Math.round(((py1 + bellyBottom) / ch) * 1000);
          const tx2 = Math.round(((px1 + safeR) / cw) * 1000);
          return { masked: true, textBox: [ty1, tx1, ty2, tx2] };
        }
      }

      return { masked: true, textBox: bbox };
    } catch {
      return { masked: false, textBox: bbox };
    }
  }

  function fitBubbleTypography(text, boxWidth, boxHeight, { kind = 'dialogue', shape = 'oval', bold = false, italic = false, measure } = {}) {
    const isRounded = shape !== 'rect' && kind !== 'narration';
    const padXRatio = isRounded ? 0.1 : 0.06;
    const padYRatio = isRounded ? 0.08 : 0.06;

    const calcAvail = (w, h) => ({
      w: Math.max(24, w - Math.max(6, Math.round(w * padXRatio)) * 2),
      h: Math.max(18, h - Math.max(5, Math.round(h * padYRatio)) * 2)
    });

    const lineRatio = kind === 'shout' ? 1.14 : 1.18;
    const estimateFits = (fontSize, availW, availH) => {
      const lineHeight = fontSize * lineRatio;
      if (typeof measure === 'function') {
        const res = measure(fontSize, availW, lineHeight);
        return res.height <= availH && res.width <= availW + 2;
      }
      const avgCharW = fontSize * (bold ? 0.57 : 0.52) * (kind === 'shout' ? 1.08 : 1);
      const words = String(text || '').trim().split(/\s+/).filter(Boolean);
      if (!words.length) return true;
      let lines = 1, lineW = 0;
      for (const word of words) {
        const wordW = word.length * avgCharW;
        if (wordW > availW) {
          if (lineW > 0) { lines++; lineW = 0; }
          lines += Math.ceil(wordW / availW) - 1;
          lineW = wordW % availW;
        } else if (lineW === 0) {
          lineW = wordW;
        } else if (lineW + avgCharW * 0.5 + wordW <= availW) {
          lineW += avgCharW * 0.5 + wordW;
        } else {
          lines++;
          lineW = wordW;
        }
      }
      return lines * lineHeight <= availH;
    };

    const cap = kind === 'shout' ? MAX_SHOUT_FONT_PX : MAX_DIALOGUE_FONT_PX;
    const maxFont = Math.max(MIN_FONT_PX, Math.min(cap, Math.min(boxWidth * 0.22, boxHeight * 0.28)));
    const avail = calcAvail(boxWidth, boxHeight);

    if (estimateFits(MIN_FONT_PX, avail.w, avail.h)) {
      let lo = MIN_FONT_PX, hi = maxFont, best = MIN_FONT_PX;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        if (estimateFits(mid, avail.w, avail.h)) { best = mid; lo = mid; }
        else hi = mid;
      }
      return {
        fontSize: Math.round(best * 10) / 10,
        lineHeight: lineRatio,
        expanded: false,
        width: boxWidth,
        height: boxHeight,
        padX: Math.max(3, Math.round(boxWidth * padXRatio)),
        padY: Math.max(3, Math.round(boxHeight * padYRatio))
      };
    }

    // Option A fallback: keep readable MIN_FONT_PX and gently expand the bubble container
    let expW = boxWidth, expH = boxHeight;
    for (const [scaleW, scaleH] of [[1.15, 1.15], [1.28, 1.28], [1.42, 1.42], [1.58, 1.58]]) {
      expW = Math.round(boxWidth * scaleW);
      expH = Math.round(boxHeight * scaleH);
      const nextAvail = calcAvail(expW, expH);
      if (estimateFits(MIN_FONT_PX, nextAvail.w, nextAvail.h)) break;
    }
    return {
      fontSize: MIN_FONT_PX,
      lineHeight: 1.15,
      expanded: true,
      width: expW,
      height: expH,
      padX: Math.max(5, Math.round(expW * 0.06)),
      padY: Math.max(4, Math.round(expH * 0.06))
    };
  }

  function createComicOverlay() {
    ensureComicFonts();
    const pages = new Map();
    let closed = false, visible = true, opacity = 0.96, frame = null;
    let hoverEntry = null, hoverTimer = null, comparison = null, backdrop = null, pointer = null;
    let hoverProgress = null, progressAnimation = null;

    // Dedicated offscreen measurer with overflow:visible & height:auto so text is NEVER clipped
    const measurer = document.createElement('div');
    measurer.dataset.inkport = 'comic-measurer';
    measurer.setAttribute('aria-hidden', 'true');
    measurer.style.cssText = 'all:initial;position:fixed;left:-99999px;top:-99999px;visibility:hidden;pointer-events:none;box-sizing:border-box;height:auto;overflow:visible;white-space:pre-wrap;overflow-wrap:break-word;word-break:normal;text-wrap:balance;';
    document.documentElement.append(measurer);

    function measureOffscreen(entry, fontSize, availW, lineHeightPx) {
      const style = entry.data.style || {};
      measurer.style.fontFamily = fontStackFor(entry.data.kind);
      measurer.style.fontWeight = String(style.bold || entry.data.kind === 'shout' ? 800 : 500);
      measurer.style.fontStyle = style.italic || entry.data.kind === 'thought' ? 'italic' : 'normal';
      measurer.style.textTransform = entry.data.kind === 'shout' ? 'uppercase' : 'none';
      measurer.style.fontSize = `${fontSize}px`;
      measurer.style.lineHeight = `${lineHeightPx}px`;
      measurer.style.width = `${Math.max(20, Math.floor(availW))}px`;
      measurer.textContent = entry.data.translation;
      return {
        width: measurer.scrollWidth,
        height: measurer.scrollHeight
      };
    }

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
      const shadow = hoverProgress.attachShadow({ mode: 'open' });
      shadow.innerHTML = `<style>
        :host{pointer-events:none!important}*{box-sizing:border-box;pointer-events:none}
        .hint{display:flex;align-items:center;gap:7px;width:100%;height:32px;padding:4px 9px 4px 5px;border:1px solid #c6d3c8;border-radius:20px;background:#f8f5ec;color:#214b3c;box-shadow:0 2px 8px #17212526;font:500 12px/1.2 system-ui,sans-serif;white-space:nowrap;overflow:hidden}
        svg{display:block;width:24px;height:24px;flex:none}circle{fill:none;stroke-width:2.5}
        .track{stroke:#214b3c26}.progress{stroke:#214b3c;stroke-linecap:round;stroke-dasharray:100;stroke-dashoffset:100;transform:rotate(-90deg);transform-origin:12px 12px}
      </style><div class="hint"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><circle class="track" cx="12" cy="12" r="9"/><circle class="progress" cx="12" cy="12" r="9" pathLength="100"/></svg><span>So sánh</span></div>`;
      document.documentElement.append(hoverProgress); positionHoverProgress();
      progressAnimation = shadow.querySelector('.progress').animate?.(
        [{ strokeDashoffset: '100' }, { strokeDashoffset: '0' }],
        { duration: HOVER_DELAY, easing: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'steps(5, end)' : 'linear', fill: 'forwards' }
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
      if (closed || !visible || hoverEntry !== entry || !entry.image.isConnected) { endComparison(); return; }
      const rect = entry.box.getBoundingClientRect();
      if (!contains(rect, pointer)) { endComparison(); return; }
      backdrop = document.createElement('div'); backdrop.dataset.inkport = 'compare-backdrop';
      backdrop.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483645;pointer-events:none;background:rgba(23,33,37,.18);backdrop-filter:blur(3px);';
      comparison = document.createElement('div'); comparison.dataset.inkport = 'comparison';
      comparison.setAttribute('role', 'region'); comparison.setAttribute('aria-label', 'So sánh bản dịch và bản gốc');
      comparison.tabIndex = 0;
      const width = Math.min(Math.max(240, rect.width + 40), Math.max(1, innerWidth - 16));
      const left = Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, innerWidth - width - 8));
      const top = Math.max(8, Math.min(rect.top - 12, innerHeight - 140));
      comparison.style.cssText = `all:initial;position:fixed;z-index:2147483646;box-sizing:border-box;display:block;pointer-events:auto;overflow:auto;left:${left}px;top:${top}px;width:${width}px;max-height:${Math.max(120, innerHeight - top - 8)}px;border-radius:10px;background:#F8F5EC;color:#172125;border:1px solid #8a9690;box-shadow:0 10px 32px rgba(0,0,0,.28);padding:12px 14px;font:14px/1.5 'InkportComic','Be Vietnam Pro',system-ui,sans-serif;`;
      const translated = document.createElement('div');
      translated.dataset.inkport = 'compare-translation';
      translated.style.cssText = 'font-weight:600;color:#172125;white-space:pre-wrap;';
      translated.textContent = entry.data.translation;
      const original = document.createElement('div');
      original.dataset.inkport = 'compare-original';
      original.style.cssText = 'margin-top:8px;padding-top:8px;border-top:1px solid #c6d3c8;font-size:13px;color:#4a5a54;white-space:pre-wrap;';
      original.textContent = entry.data.original || '(Không có nguyên văn)';
      comparison.append(translated, original);
      document.documentElement.append(backdrop, comparison);
    }

    function allEntries() {
      const list = [];
      for (const page of pages.values()) for (const entry of page.bubbles) list.push(entry);
      return list;
    }

    function onPointerMove(event) {
      if (!visible || closed) { endComparison(); return; }
      if (comparison?.contains(event.target)) return;
      if (event.pointerType === 'touch' || event.buttons) { endComparison(); return; }
      pointer = { x: event.clientX, y: event.clientY };
      if (comparison && (comparison.contains(event.target) || (hoverEntry && contains(hoverEntry.box.getBoundingClientRect(), pointer)))) return;
      const owned = event.target.closest?.('[data-inkport]');
      const isComicBubble = owned?.dataset?.inkport === 'comic-bubble';
      const entry = (owned && !isComicBubble) ? null : allEntries().find(item => !item.box.hidden && contains(item.box.getBoundingClientRect(), pointer));
      if (entry === hoverEntry) { positionHoverProgress(); return; }
      endComparison();
      if (entry) { hoverEntry = entry; showHoverProgress(); hoverTimer = setTimeout(() => startComparison(entry), HOVER_DELAY); }
    }
    function onPointerDown(event) { if (!comparison?.contains(event.target)) endComparison(); }
    function onPointerOut(event) { if (!event.relatedTarget) endComparison(); }
    function onKeyDown(event) { if (event.key === 'Escape') endComparison(); }
    function onScroll(event) { if (comparison?.contains(event.target)) return; endComparison(); }
    function onResize() { endComparison(); schedule(); }

    const observer = new ResizeObserver(schedule);
    // Periodically re-sync absolute positions if images above lazy-load and shift page layout
    const layoutSync = setInterval(() => { if (!closed && visible && pages.size) schedule(); }, 600);
    function schedule() { if (!closed && frame === null) frame = requestAnimationFrame(layout); }

    function applyBubbleBg(box, entry) {
      if (entry.masked && !entry.fit?.expanded) {
        box.style.backgroundColor = 'transparent';
        return;
      }
      const rgb = hexToRgb(entry.bgColor);
      // At default 94%+ opacity, render fully opaque so original comic ink never bleeds through.
      const effectiveAlpha = opacity >= 0.94 ? 1 : opacity;
      box.style.backgroundColor = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${effectiveAlpha})`;
    }

    function ensureMaskCanvas(image, page, srcCanvas) {
      if (!srcCanvas) return null;
      if (!page.maskCanvas) {
        const mask = document.createElement('canvas');
        mask.dataset.inkport = 'comic-mask';
        mask.width = srcCanvas.width;
        mask.height = srcCanvas.height;
        mask.style.cssText = 'all:initial;position:absolute;z-index:2147483643;pointer-events:none;display:block;';
        document.documentElement.append(mask);
        page.maskCanvas = mask;
      }
      return page.maskCanvas;
    }

    function layout() {
      frame = null;
      if (closed) return;
      const sx = window.scrollX || 0;
      const sy = window.scrollY || 0;
      for (const [image, page] of pages.entries()) {
        const connected = image.isConnected;
        const rect = connected ? image.getBoundingClientRect() : null;
        const valid = Boolean(rect && rect.width > 10 && rect.height > 10);
        const docLeft = valid ? rect.left + sx : 0;
        const docTop = valid ? rect.top + sy : 0;

        if (page.maskCanvas) {
          const showMask = visible && connected && valid;
          page.maskCanvas.hidden = !showMask;
          page.maskCanvas.style.setProperty('display', showMask ? 'block' : 'none', 'important');
          if (showMask) {
            page.maskCanvas.style.left = `${Math.round(docLeft)}px`;
            page.maskCanvas.style.top = `${Math.round(docTop)}px`;
            page.maskCanvas.style.width = `${Math.round(rect.width)}px`;
            page.maskCanvas.style.height = `${Math.round(rect.height)}px`;
            page.maskCanvas.style.opacity = String(opacity >= 0.94 ? 1 : opacity);
          }
        }

        for (const entry of page.bubbles) {
          const show = visible && connected && valid;
          entry.box.hidden = !show;
          entry.box.style.setProperty('display', show ? 'flex' : 'none', 'important');
          if (!show) continue;

          const [y1, x1, y2, x2] = entry.textBox || entry.data.bbox;
          const rawW = Math.max(24, ((x2 - x1) / 1000) * rect.width);
          const rawH = Math.max(18, ((y2 - y1) / 1000) * rect.height);
          const centerX = docLeft + ((x1 + x2) / 2000) * rect.width;
          const centerY = docTop + ((y1 + y2) / 2000) * rect.height;

          const sizeKey = `${Math.round(rawW)}x${Math.round(rawH)}`;
          if (entry.sizeKey !== sizeKey) {
            entry.sizeKey = sizeKey;
            const style = entry.data.style || {};
            const fit = fitBubbleTypography(entry.data.translation, rawW, rawH, {
              kind: entry.data.kind,
              shape: entry.data.shape,
              bold: style.bold,
              italic: style.italic,
              measure: (fs, aw, lh) => measureOffscreen(entry, fs, aw, lh)
            });
            entry.fit = fit;
            entry.box.style.width = `${Math.round(fit.width)}px`;
            entry.box.style.height = `${Math.round(fit.height)}px`;
            entry.box.style.padding = `${fit.padY}px ${fit.padX}px`;
            entry.box.style.borderRadius = fit.expanded ? '10px' : borderRadiusFor(entry.data.shape, entry.data.kind);
            entry.box.style.boxShadow = fit.expanded ? '0 2px 10px rgba(0,0,0,0.22)' : 'none';
            entry.box.style.border = fit.expanded ? '1px solid rgba(23,33,37,0.22)' : 'none';
            entry.textEl.style.fontSize = `${fit.fontSize}px`;
            entry.textEl.style.lineHeight = String(fit.lineHeight);
          }

          const fit = entry.fit;
          const left = Math.max(docLeft, Math.min(centerX - fit.width / 2, docLeft + rect.width - fit.width));
          const top = Math.max(docTop, Math.min(centerY - fit.height / 2, docTop + rect.height - fit.height));
          entry.box.style.left = `${Math.round(left)}px`;
          entry.box.style.top = `${Math.round(top)}px`;
          applyBubbleBg(entry.box, entry);
        }
      }
    }

    function createBubbleEntry(image, page, bubble, sampledCanvas) {
      const style = bubble.style || {};
      const bgColor = sampledCanvas
        ? sampleBubbleBgColor(sampledCanvas, bubble.bbox, style.bgColor || '#ffffff')
        : (style.bgColor || '#ffffff');
      const textColor = ensureReadableTextColor(style.textColor || '#111111', bgColor);
      const maskCanvas = ensureMaskCanvas(image, page, sampledCanvas);
      const { masked, textBox } = maskCanvas
        ? paintCleanBubbleMask(maskCanvas, sampledCanvas, bubble.bbox, bgColor, bubble.shape, bubble.kind)
        : { masked: false, textBox: bubble.bbox };

      const box = document.createElement('div');
      box.dataset.inkport = 'comic-bubble';
      box.dataset.kind = bubble.kind || 'dialogue';
      // position:absolute on documentElement locks bubbles to page content at native scroll FPS!
      box.style.cssText = 'all:initial;position:absolute;z-index:2147483644;box-sizing:border-box;display:flex;align-items:center;justify-content:center;pointer-events:none;overflow:hidden;';

      const textEl = document.createElement('span');
      textEl.textContent = bubble.translation;
      const align = style.align || (bubble.kind === 'narration' ? 'left' : 'center');
      const strokeCss = style.stroke
        ? (luminance(hexToRgb(textColor)) > 140
          ? 'text-shadow:-1px -1px 0 #111,1px -1px 0 #111,-1px 1px 0 #111,1px 1px 0 #111;'
          : 'text-shadow:-1px -1px 0 #fff,1px -1px 0 #fff,-1px 1px 0 #fff,1px 1px 0 #fff;')
        : '';
      textEl.style.cssText = `display:block;width:100%;font-family:${fontStackFor(bubble.kind)};font-weight:${style.bold || bubble.kind === 'shout' ? 800 : 400};font-style:${style.italic || bubble.kind === 'thought' ? 'italic' : 'normal'};text-transform:${bubble.kind === 'shout' ? 'uppercase' : 'none'};text-align:${align};color:${textColor};white-space:pre-wrap;overflow-wrap:break-word;word-break:normal;text-wrap:balance;${strokeCss}`;
      box.append(textEl);
      document.documentElement.append(box);
      return { image, data: bubble, box, textEl, bgColor, textColor, masked, textBox, sizeKey: null, fit: null };
    }

    function addPageBubble(image, bubble, sampledCanvas = null) {
      if (closed || !image || !bubble) return;
      let page = pages.get(image);
      if (!page) {
        observer.observe(image);
        page = { bubbles: [], maskCanvas: null };
        pages.set(image, page);
      }
      if (page.bubbles.some(existing => bboxIoU(existing.data.bbox, bubble.bbox) > 0.45)) return;
      page.bubbles.push(createBubbleEntry(image, page, bubble, sampledCanvas));
      schedule();
    }

    function setPageBubbles(image, bubbles, sampledCanvas = null) {
      if (closed || !image) return;
      const existing = pages.get(image);
      if (existing) {
        for (const item of existing.bubbles) item.box.remove();
        existing.maskCanvas?.remove();
      } else {
        observer.observe(image);
      }

      const page = { bubbles: [], maskCanvas: null };
      for (const bubble of bubbles) page.bubbles.push(createBubbleEntry(image, page, bubble, sampledCanvas));
      pages.set(image, page);
      schedule();
    }

    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    document.addEventListener('pointermove', onPointerMove, true);
    document.addEventListener('pointerout', onPointerOut, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('visibilitychange', endComparison);
    window.addEventListener('blur', endComparison);

    return {
      addPageBubble,
      setPageBubbles,
      settings(options = {}) {
        endComparison();
        if (typeof options.visible === 'boolean') visible = options.visible;
        if (Number.isFinite(options.opacity)) opacity = Math.max(0.2, Math.min(1, options.opacity));
        schedule();
      },
      clear() {
        endComparison();
        for (const page of pages.values()) {
          for (const item of page.bubbles) item.box.remove();
          page.maskCanvas?.remove();
        }
        pages.clear();
      },
      close() {
        if (closed) return;
        closed = true;
        endComparison();
        observer.disconnect();
        clearInterval(layoutSync);
        if (frame !== null) cancelAnimationFrame(frame);
        window.removeEventListener('scroll', onScroll, true);
        window.removeEventListener('resize', onResize);
        document.removeEventListener('pointermove', onPointerMove, true);
        document.removeEventListener('pointerout', onPointerOut, true);
        document.removeEventListener('pointerdown', onPointerDown, true);
        document.removeEventListener('keydown', onKeyDown, true);
        document.removeEventListener('visibilitychange', endComparison);
        window.removeEventListener('blur', endComparison);
        measurer.remove();
        for (const page of pages.values()) {
          for (const item of page.bubbles) item.box.remove();
          page.maskCanvas?.remove();
        }
        pages.clear();
      }
    };
  }

  globalThis.InkportComic = {
    detectComicImages,
    getLazyImageUrl,
    isImageLoaded,
    computeViewportScore,
    pickNextComicPage,
    computeSlices,
    detectCandidateBubblesFromRgba,
    detectCandidateBubbles,
    annotateSetOfMark,
    extractSlicesFromDataUrl,
    extractImageSlices,
    mapSliceBubbleToImage,
    deduplicateBubbles,
    fitBubbleTypography,
    createComicOverlay
  };
})();
