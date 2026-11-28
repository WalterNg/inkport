(() => {
  if (globalThis.InkportDetector) return;
  const excluded = 'script,style,noscript,nav,header,footer,aside,form,button,textarea,input,select,iframe,canvas,[hidden],[aria-hidden="true"],[data-inkport],.ad,.ads,.advertisement,[role="navigation"],main.content[data-type="cjk"][id^="c-"] .review';
  function visible(node) {
    for (let el = node; el; el = el.parentElement) {
      if (el.matches(excluded)) return false;
      if (el.matches('details:not([open])')) { const summary = Array.from(el.children).find(child => child.tagName === 'SUMMARY'); if (!summary?.contains(node)) return false; }
      const css = el.ownerDocument.defaultView.getComputedStyle(el);
      if (css.display === 'none' || css.visibility === 'hidden' || css.opacity === '0') return false;
    }
    return true;
  }
  function breakCount(range) {
    const root = range.commonAncestorContainer;
    if (root.nodeType !== 1) return 0;
    return Array.from(root.querySelectorAll('br')).filter(br => range.intersectsNode(br) && visible(br)).length;
  }
  function normalize(text) { return text.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim(); }
  // Chỉ coi lời kêu gọi của trang và cụm điều hướng rõ ràng là ranh giới;
  // không loại câu truyện chỉ vì có URL hay các từ như “收藏”, “目录”.
  function boilerplate(text, nodes = []) {
    const value = normalize(text);
    return /^(?:(?:目录|上一[页章]|下一[页章]|首页|尾页|返回书页|返回目录)[\s|·»«]*)+$/.test(value) ||
      /^(?:哦[豁嚯][，,、\s]*)?小伙伴们.*(?:书库|書庫).*(?:收藏|推荐|推薦)/.test(value) ||
      (/^(?:传送门|傳送門)\s*[：:]/.test(value) && !/[。！？!?]/.test(value) &&
        (nodes.some(node => node.parentElement.closest('a')) || /[：:]\s*(?:排行榜单|排行榜單|最新更新|小说推荐|小說推薦)/.test(value)));
  }
  function blocks(root = document.body, interval) {
    const doc = root.ownerDocument;
    const walker = doc.createTreeWalker(root, 4); let textNode; const pieces = [];
    if (interval?.first && interval.first !== root) walker.currentNode = interval.first;
    while ((textNode = walker.nextNode())) {
      if (interval?.last && !interval.last.contains(textNode) && (interval.last.compareDocumentPosition(textNode) & 4)) break;
      const parent = textNode.parentElement; if (!parent || !visible(parent) || !textNode.textContent.length) continue;
      let block = parent.closest('p,div,article,section,blockquote,li,h1,h2,h3,td') || parent;
      // Giữ text inline cùng nhau; chỉ đánh giá ranh giới sau khi ghép đủ dòng BR.
      if (pieces.at(-1)?.[0] !== block) pieces.push([block, []]); pieces.at(-1)[1].push(textNode);
    }
    const result = [];
    for (const [element, nodes] of pieces) {
      const lines = [];
      for (const node of nodes) {
        let separate = false;
        if (lines.length) {
          const between = doc.createRange(); between.setStartAfter(lines.at(-1).at(-1)); between.setEndBefore(node);
          separate = breakCount(between) > 0;
        }
        if (!lines.length || separate) lines.push([]);
        lines.at(-1).push(node);
      }
      // Tách truyện khỏi menu/quảng bá dù marker bị chia thành nhiều span/link.
      const groups = [];
      for (const line of lines) {
        const noise = boilerplate(line.map(node => node.textContent).join(''), line);
        if (!groups.length || groups.at(-1).noise !== noise) groups.push({ nodes: [], noise });
        groups.at(-1).nodes.push(...line);
      }
      for (const { nodes: group, noise } of groups) {
        const text = normalize(group.map((node, i) => {
          let separator = '';
          if (i) {
            const between = doc.createRange(); between.setStartAfter(group[i - 1]); between.setEndBefore(node);
            const breaks = breakCount(between); separator = breaks ? '\n'.repeat(Math.min(breaks, 2)) : '';
          }
          return separator + node.textContent;
        }).join(''));
        if (text.length >= 1) result.push({ element, nodes: group, text, boilerplate: noise, originals: group.map(node => node.textContent), elementText: element.textContent });
      }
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
    // Các marker kết thúc nằm cùng container với truyện vẫn phải bị cắt.
    // Chỉ cắt sau khi đã có đủ văn xuôi để tránh chọn trang menu/quảng bá.
    let proseLength = 0;
    for (let i = 0; i < selected.length; i++) {
      if (selected[i].boilerplate) {
        if (proseLength >= 200) { selected.splice(i); break; }
        if (proseLength === 0) { selected.splice(i--, 1); continue; }
      }
      proseLength += selected[i]?.text.length || 0;
    }
    const length = selected.reduce((n, b) => n + b.text.length, 0);
    return { blocks: selected, confident: length >= 200 };
  }
  function snapshot(list, text) {
    const nodes = list.flatMap(b => b.nodes).map(node => ({ node, text: node.textContent }));
    let root = list[0]?.element;
    while (root && !root.contains(list.at(-1).element)) root = root.parentElement;
    return { blocks: list, nodes, text: text ?? list.map(b => b.text).join('\n\n'),
      valid() {
        if (!root?.isConnected || !nodes.length || !nodes.every(({node, text}) => node.isConnected && node.textContent === text)) return false;
        // So đúng các đoạn đủ điều kiện lấy nguồn; tooltip/bình luận bị loại không phải thay đổi truyện.
        const latest = blocks(root, { first: list[0].element, last: list.at(-1).element });
        const first = latest.findIndex(block => block.nodes.includes(nodes[0].node));
        const last = latest.findIndex(block => block.nodes.includes(nodes.at(-1).node));
        if (first < 0 || last < first || last - first + 1 !== list.length) return false;
        return list.every((block, i) => {
          const next = latest[first + i];
          return next.element === block.element && next.text === block.text && next.nodes.length === block.nodes.length &&
            next.nodes.every((node, j) => node === block.nodes[j] && node.textContent === block.originals[j]);
        });
      } };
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
