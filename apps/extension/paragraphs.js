(() => {
  if (globalThis.InkportParagraphs) return;
  const marks = node => {
    const result = []; const css = getComputedStyle(node.parentElement);
    if (node.parentElement.closest('b,strong') || Number(css.fontWeight) >= 600 || css.fontWeight === 'bold') result.push('bold');
    if (node.parentElement.closest('i,em') || css.fontStyle === 'italic') result.push('italic');
    return result;
  };
  function build(snapshot) {
    const segments = [];
    for (const block of snapshot.blocks) {
      const groups = [[]]; let previous = null;
      for (const node of block.nodes) {
        let separator = '';
        if (previous) {
          const between = document.createRange(); between.setStartAfter(previous); between.setEndBefore(node);
          const breaks = globalThis.InkportDetector.breakCount(between);
          if (breaks) {
            if (block.element.matches('div,article,section')) groups.push([]); else separator = '\n'.repeat(breaks);
          }
        }
        groups.at(-1).push({node, separator}); previous = node;
      }
      for (const group of groups) {
        const selected = [], prefix = [], suffix = []; let seen = false;
        for (const {node, separator} of group) {
          const included = !snapshot.range || snapshot.range.intersectsNode(node);
          const start = included ? (snapshot.range?.startContainer === node ? snapshot.range.startOffset : 0) : 0;
          const end = included ? (snapshot.range?.endContainer === node ? snapshot.range.endOffset : node.length) : 0;
          const format = marks(node);
          if (included && end > start) {
            if (separator && !seen) prefix.push({text: separator, marks: [], explicit: true});
            if (start) prefix.push({node, text: node.textContent.slice(0, start), marks: format});
            if (separator && seen) selected.push({node, start, end: start, text: separator, marks: [], explicit: true});
            selected.push({node, start, end, text: node.textContent.slice(start, end), marks: format}); seen = true;
            if (end < node.length) suffix.push({node, text: node.textContent.slice(end), marks: format});
          } else {
            const target = seen ? suffix : prefix;
            if (separator) target.push({text: separator, marks: [], explicit: true});
            target.push({node, text: node.textContent, marks: format});
          }
        }
        if (!selected.some(piece => piece.text.trim())) continue;
        const range = document.createRange(); range.setStart(selected[0].node, selected[0].start); range.setEnd(selected.at(-1).node, selected.at(-1).end);
        const displayRange = document.createRange(); displayRange.setStart(group[0].node, 0); displayRange.setEnd(group.at(-1).node, group.at(-1).node.length);
        // Normalize HTML layout whitespace across inline node boundaries. BRs remain explicit.
        let previousSpace = true;
        const pieces = [...prefix, ...selected, ...suffix];
        for (const piece of pieces) {
          const mode = piece.node ? getComputedStyle(piece.node.parentElement).whiteSpace : 'normal';
          if (piece.explicit) { previousSpace = true; continue; }
          if (!/^(pre|pre-wrap|break-spaces)$/.test(mode)) {
            piece.text = piece.text.replace(mode === 'pre-line' ? /[ \t\r\f]+/g : /[ \t\r\n\f]+/g, ' ');
            if (previousSpace) piece.text = piece.text.replace(/^ /, '');
          }
          if (piece.text) previousSpace = /[ \n]$/.test(piece.text);
        }
        const lastPiece = pieces.at(-1);
        if (lastPiece && !lastPiece.explicit && !/^(pre|pre-wrap|break-spaces)$/.test(getComputedStyle(lastPiece.node.parentElement).whiteSpace)) lastPiece.text = lastPiece.text.replace(/ $/, '');
        const runs = [];
        for (const piece of selected.filter(piece => piece.text)) {
          const last = runs.at(-1);
          if (last && JSON.stringify(last.marks) === JSON.stringify(piece.marks)) last.text += piece.text;
          else runs.push({text: piece.text, marks: piece.marks});
        }
        segments.push({id: `p${segments.length + 1}`, runs, range, displayRange, prefix, suffix, element: block.element});
      }
    }
    if (!segments.length || segments.length > 1000 || segments.some(segment => segment.runs.length > 256)) throw Error('Vùng có quá nhiều đoạn hoặc định dạng để phủ. Hãy chọn vùng nhỏ hơn.');
    return segments;
  }
  const metadata = segments => segments.map(({id, runs}) => ({id, runs}));
  function parser(expected, receive) {
    let buffer = '', index = 0, total = 0, failed = false;
    const error = () => { failed = true; throw Error('Cấu trúc bản dịch không hợp lệ; bản dịch chưa hoàn tất.'); };
    function line(value) {
      if (!value.trim()) return;
      let record; try { record = JSON.parse(value); } catch { error(); }
      const source = expected[index];
      if (!source || record.id !== source.id || !Array.isArray(record.runs) || record.runs.length !== source.runs.length) error();
      for (let i = 0; i < record.runs.length; i++) {
        const run = record.runs[i];
        if (!run || typeof run.text !== 'string' || (!run.text.trim() && source.runs[i].text.trim()) || (!source.runs[i].text.trim() && run.text !== source.runs[i].text) || run.text.length > 100000 || JSON.stringify(run.marks) !== JSON.stringify(source.runs[i].marks) || JSON.stringify(run.text.match(/\n+/g) || []) !== JSON.stringify(source.runs[i].text.match(/\n+/g) || [])) error();
      }
      index++; receive({ id: record.id, runs: record.runs.map(run => ({text: run.text, marks: [...run.marks]})) }, index);
    }
    return {
      push(text) {
        if (failed) error(); total += text.length; buffer += text;
        if (total > 2000000 || buffer.length > 200000) error();
        let at; while ((at = buffer.indexOf('\n')) !== -1) { const value = buffer.slice(0, at); buffer = buffer.slice(at + 1); line(value); }
      },
      finish() { if (failed) error(); if (buffer.trim()) line(buffer); buffer = ''; if (index !== expected.length) error(); return index; },
      get count() { return index; }
    };
  }
  globalThis.InkportParagraphs = { build, metadata, parser };
})();
