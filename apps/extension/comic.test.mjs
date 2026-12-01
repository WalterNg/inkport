import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function loadComicModule() {
  const source = readFileSync(new URL('./comic.js', import.meta.url), 'utf8');
  const context = {
    globalThis: {},
    Math, Number, String, Array, Object, Map, Set, Boolean, Date, Promise, Error,
    Uint8Array, Int32Array,
    setTimeout, clearTimeout
  };
  context.globalThis = context;
  vm.runInNewContext(source, context);
  return context.InkportComic;
}

test('computeSlices keeps standard manga pages as 1 slice and splits tall webtoons with overlap', () => {
  const Comic = loadComicModule();

  const manga = Comic.computeSlices(900, 1400);
  assert.equal(manga.length, 1);
  assert.equal(manga[0].yOffsetRatio, 0);
  assert.equal(manga[0].heightRatio, 1);

  const webtoon = Comic.computeSlices(800, 5000);
  assert.ok(webtoon.length >= 3);
  assert.equal(webtoon[0].yOffsetRatio, 0);
  const last = webtoon.at(-1);
  assert.ok(Math.abs((last.yOffsetRatio + last.heightRatio) - 1) < 0.001);
  // Adjacent slices must overlap so bubbles near cut lines aren't split cleanly
  assert.ok(webtoon[0].yOffsetRatio + webtoon[0].heightRatio > webtoon[1].yOffsetRatio);
});

test('mapSliceBubbleToImage and deduplicateBubbles merge overlapping slice detections', () => {
  const Comic = loadComicModule();
  const slice0 = { yOffsetRatio: 0, heightRatio: 0.5 };
  const slice1 = { yOffsetRatio: 0.4, heightRatio: 0.6 };

  const bFrom0 = Comic.mapSliceBubbleToImage({
    bbox: [840, 100, 980, 400], // near bottom edge of slice0 -> full Y: 420..490
    translation: 'Chờ chút!'
  }, slice0);
  const bFrom1 = Comic.mapSliceBubbleToImage({
    bbox: [33, 102, 150, 398], // same bubble near top of slice1 -> full Y: 420..490
    translation: 'Chờ chút đã!'
  }, slice1);
  const distinct = Comic.mapSliceBubbleToImage({
    bbox: [500, 500, 700, 850],
    translation: 'Đừng chạy!'
  }, slice1);

  const merged = Comic.deduplicateBubbles([bFrom0, bFrom1, distinct]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].translation, 'Chờ chút đã!');
  assert.equal(merged[1].translation, 'Đừng chạy!');
});

test('fitBubbleTypography shrinks font size to fit bubble and expands gently only on severe overflow', () => {
  const Comic = loadComicModule();

  const shortFit = Comic.fitBubbleTypography('Đi thôi!', 140, 100, { kind: 'dialogue', shape: 'oval' });
  assert.equal(shortFit.expanded, false);
  assert.ok(shortFit.fontSize >= 12 && shortFit.fontSize <= 16.5);
  assert.equal(shortFit.width, 140);
  assert.equal(shortFit.height, 100);

  const mediumFit = Comic.fitBubbleTypography(
    'Chúng ta không thể ở lại đây lâu hơn nữa, bọn chúng sắp tới rồi!',
    115, 88, { kind: 'dialogue', shape: 'oval' }
  );
  assert.equal(mediumFit.expanded, false);
  assert.ok(mediumFit.fontSize < shortFit.fontSize);
  assert.ok(mediumFit.fontSize >= 10.5);

  const overflowFit = Comic.fitBubbleTypography(
    'Đây là một đoạn thoại cực kỳ dài vượt quá sức chứa của một bong bóng thoại nhỏ xíu trong truyện tranh nên cần nới nhẹ hộp thoại để người đọc vẫn đọc rõ ràng.',
    90, 70, { kind: 'dialogue', shape: 'oval' }
  );
  assert.equal(overflowFit.expanded, true);
  assert.equal(overflowFit.fontSize, 10.5);
  assert.ok(overflowFit.width > 90);
  assert.ok(overflowFit.height > 70);
});

test('detectCandidateBubblesFromRgba finds enclosed white speech bubbles with text strokes and ignores margins/empty boxes', () => {
  const Comic = loadComicModule();
  const w = 200, h = 260;
  const rgba = new Uint8Array(w * h * 4);
  // Fill dark panel background (gray 80)
  for (let i = 0; i < w * h * 4; i += 4) {
    rgba[i] = 80; rgba[i + 1] = 80; rgba[i + 2] = 80; rgba[i + 3] = 255;
  }
  const paintRect = (x1, y1, x2, y2, gray) => {
    for (let y = y1; y <= y2; y++) {
      for (let x = x1; x <= x2; x++) {
        const idx = (y * w + x) * 4;
        rgba[idx] = gray; rgba[idx + 1] = gray; rgba[idx + 2] = gray; rgba[idx + 3] = 255;
      }
    }
  };
  // Bubble 1: enclosed white bubble with dark text strokes inside
  paintRect(20, 25, 95, 105, 255);
  for (let y = 40; y <= 90; y += 10) {
    for (let x = 32; x <= 82; x += 6) paintRect(x, y, x + 2, y + 4, 20);
  }
  // Empty white box (no text strokes inside) — should be ignored
  paintRect(115, 25, 180, 100, 255);
  // Border-touching white margin — should be ignored
  paintRect(0, 200, 199, 259, 255);

  const cands = Comic.detectCandidateBubblesFromRgba(rgba, w, h);
  assert.equal(cands.length, 1);
  assert.equal(cands[0].id, 1);
  assert.ok(cands[0].bbox[1] >= 80 && cands[0].bbox[1] <= 140); // x1 near 20/200 = 100
  assert.ok(cands[0].bbox[3] >= 440 && cands[0].bbox[3] <= 500); // x2 near 95/200 = 475
});

test('detectCandidateBubblesFromRgba detects borderless or seam-cut webtoon bubbles on white gutters', () => {
  const Comic = loadComicModule();
  const w = 240, h = 300;
  const rgba = new Uint8Array(w * h * 4);
  // Pure white webtoon background (touches all borders!)
  rgba.fill(255);
  const paintRect = (x1, y1, x2, y2, gray) => {
    for (let y = y1; y <= y2; y++) {
      for (let x = x1; x <= x2; x++) {
        const idx = (y * w + x) * 4;
        rgba[idx] = gray; rgba[idx + 1] = gray; rgba[idx + 2] = gray; rgba[idx + 3] = 255;
      }
    }
  };
  // Speech text sitting right near y=0 on pure white background (seam-cut webtoon bubble!)
  for (let y = 4; y <= 60; y += 10) {
    for (let x = 50; x <= 185; x += 6) paintRect(x, y, x + 2, y + 4, 25);
  }
  const cands = Comic.detectCandidateBubblesFromRgba(rgba, w, h);
  assert.ok(cands.length >= 1, 'Expected seam-cut webtoon bubble text cluster to be detected');
  assert.ok(cands[0].bbox[0] <= 80); // near top seam
  assert.ok(cands[0].bbox[2] >= 180);
});

test('pickNextComicPage translates short chapters fully and uses a 4-page lookahead window for long chapters', () => {
  const Comic = loadComicModule();
  const makePages = n => Array.from({ length: n }, (_, i) => ({
    id: `c${i + 1}`,
    index: i,
    element: { isConnected: true, idx: i }
  }));

  // Long chapter (20 pages), reader currently at page 2
  const pages = makePages(20);
  let readerAt = 2;
  const scoreFn = el => Math.abs(el.idx - readerAt) * 1000 - (el.idx === readerAt ? 10000 : 0);
  const loadedFn = () => true;

  // Should pick anchor (2), then 3, 4, 5, 6, then 1, then pause waitingForScroll!
  const done = new Set();
  const picked = [];
  for (let step = 0; step < 8; step++) {
    const plan = Comic.pickNextComicPage(pages, { done, lookahead: 4, shortChapterMax: 8, scoreFn, loadedFn });
    if (plan.nextPageIndex === -1) {
      assert.equal(plan.waitingForScroll, true);
      assert.equal(plan.remainingCount, 20 - done.size);
      break;
    }
    picked.push(plan.nextPageIndex);
    done.add(plan.nextPageIndex);
  }
  assert.deepEqual(picked, [2, 3, 4, 5, 6, 1]);

  // Reader jumps down to page 12 -> immediately picks 12!
  readerAt = 12;
  const jumped = Comic.pickNextComicPage(pages, { done, lookahead: 4, shortChapterMax: 8, scoreFn, loadedFn });
  assert.equal(jumped.nextPageIndex, 12);
  assert.equal(jumped.waitingForScroll, false);
});
