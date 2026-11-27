(() => {
  if (globalThis.InkportDetector) return;
  const excluded = 'script,style,noscript,nav,header,footer,aside,form,button,textarea,input,select,iframe,canvas,[hidden],[aria-hidden="true"],[data-inkport],.ad,.ads,.advertisement,[role="navigation"]';
  function visible(node) {
    for (let el = node; el; el = el.parentElement) {
      if (el.matches(excluded)) return false;
      if (el.matches('details:not([open])')) { const summary = Array.from(el.children).find(child => child.tagName === 'SUMMARY'); if (!summary?.contains(node)) return false; }
      const css = el.ownerDocument.defaultView.getComputedStyle(el);
      if (css.display === 'none' || css.visibility === 'hidden' || css.opacity === '0') return false;
    }
    return true;
  }
  function breakCount(range) { return range.cloneContents().querySelectorAll('br').length; }
  function normalize(text) { return text.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim(); }
  function blocks(root = document.body) {
    const doc = root.ownerDocument;
    const walker = doc.createTreeWalker(root, 4); let textNode; const pieces = [];
    while ((textNode = walker.nextNode())) {
      const parent = textNode.parentElement; if (!parent || !visible(parent) || !textNode.textContent.length) continue;
      let block = parent.closest('p,div,article,section,blockquote,li,h1,h2,h3,td') || parent;
      // A leaf div can use BRs; child paragraph text is assigned to its own block, never its ancestor.
      if (pieces.at(-1)?.[0] !== block) pieces.push([block, []]); pieces.at(-1)[1].push(textNode);
    }
    const result = [];
    for (const [element, nodes] of pieces) {
      const text = normalize(nodes.map((node, i) => {
        let separator = '';
        if (i) {
          const between = doc.createRange(); between.setStartAfter(nodes[i - 1]); between.setEndBefore(node);
          const breaks = between.cloneContents().querySelectorAll('br').length; separator = breaks ? '\n'.repeat(Math.min(breaks, 2)) : '';
        }
        return separator + node.textContent;
      }).join(''));
      if (text.length >= 1) result.push({ element, nodes, text, originals: nodes.map(node => node.textContent), elementText: element.textContent });
    }
    return result.sort((a, b) => a.nodes[0].compareDocumentPosition(b.nodes[0]) & 2 ? 1 : -1);
  }
  function detect(root = document.body) {
    const all = blocks(root); if (!all.length) return { blocks: [], confident: false };
    const candidates = new Map();
    for (const block of all) {
      let parent = block.element;
      for (let depth = 0; parent && depth < 5; depth++, parent = parent.parentElement) {
        if (parent.matches('body,html')) break;
        if (!candidates.has(parent)) candidates.set(parent, []); candidates.get(parent).push(block);
      }
    }
    let best = null, score = 0;
    for (const [element, list] of candidates) {
      const length = list.reduce((n, b) => n + b.text.length, 0);
      const linkText = Array.from(element.querySelectorAll('a')).reduce((n, a) => n + a.textContent.length, 0);
      const prose = list.filter(b => b.text.length >= 60).length;
      const semantic = element.matches('article,main,[role="main"],#chapter,.chapter,.chapter-content,.chapter-body,.reading-content') ? 1.3 : 1;
      const candidateScore = (length - linkText * 2 + prose * 80) * semantic / (1 + element.querySelectorAll('button,input').length);
      if (candidateScore > score) { score = candidateScore; best = list; }
    }
    const selected = (best || all).filter(b => !b.element.closest('a'));
    const length = selected.reduce((n, b) => n + b.text.length, 0);
    return { blocks: selected, confident: length >= 200 };
  }
  function snapshot(list, text) {
    const boundary = list.length ? list[0].element.ownerDocument.createRange() : null;
    if (boundary) { boundary.setStart(list[0].nodes[0], 0); const last = list.at(-1).nodes.at(-1); boundary.setEnd(last, last.length); }
    const boundaryText = boundary?.toString(), boundaryBreaks = boundary ? breakCount(boundary) : 0;
    const nodes = list.flatMap(b => b.nodes).map(node => ({ node, text: node.textContent }));
    return { blocks: list, nodes, text: text ?? list.map(b => b.text).join('\n\n'),
      valid() { return nodes.length > 0 && boundary.toString() === boundaryText && breakCount(boundary) === boundaryBreaks && nodes.every(({node, text}) => node.isConnected && node.textContent === text && visible(node.parentElement)) && list.every(block => block.element.textContent === block.elementText && block.nodes.every((node, i) => node.textContent === block.originals[i])) && nodes.every(({node}, i) => !i || Boolean(nodes[i - 1].node.compareDocumentPosition(node) & 4)); } };
  }
  function fromSelection(selection, root = document.body) {
    if (!selection?.rangeCount || selection.isCollapsed) throw Error('Hãy bôi đen đoạn chương trên trang trước.');
    const range = selection.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer) || range.commonAncestorContainer.parentElement?.closest('[data-inkport]')) throw Error('Vùng bôi đen phải nằm trong nội dung trang.');
    const list = blocks(root).filter(b => b.nodes.some(node => range.intersectsNode(node)));
    if (!list.length) throw Error('Vùng bôi đen không có đoạn văn hợp lệ.');
    // Copy only eligible text nodes, clipping exactly at selection boundaries. Hidden/menu text never enters the request.
    const selected = [];
    for (const block of list) {
      const parts = []; let previous = null;
      for (const node of block.nodes) {
        if (!range.intersectsNode(node)) continue;
        let start = 0, end = node.length;
        if (range.startContainer === node) start = range.startOffset;
        if (range.endContainer === node) end = range.endOffset;
        const value = node.textContent.slice(start, end);
        if (value) {
          if (previous) { const between = root.ownerDocument.createRange(); between.setStartAfter(previous); between.setEndBefore(node); parts.push('\n'.repeat(Math.min(breakCount(between), 2))); }
          parts.push(value); previous = node;
        }
      }
      if (parts.length) selected.push(parts.join(''));
    }
    const text = normalize(selected.join('\n\n')); if (!text) throw Error('Vùng bôi đen rỗng.');
    const result = snapshot(list, text); result.range = range.cloneRange(); return result;
  }
  globalThis.InkportDetector = { blocks, detect, snapshot, fromSelection };
})();
