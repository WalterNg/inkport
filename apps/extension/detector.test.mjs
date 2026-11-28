import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';
const code = await readFile(new URL('./detector.js', import.meta.url), 'utf8');
const fixture = await readFile(new URL('./fixtures/chapter.html', import.meta.url), 'utf8');
function setup(html = fixture) {
  const window = new Window({ url: 'https://novel.example/chapter' });
  window.document.body.innerHTML = html; window.eval(code);
  return { window, doc: window.document, D: window.InkportDetector };
}
test('fixture detects prose, BRs, nested p once; excludes navigation/hidden/sidebar/scripts', () => {
  const { D } = setup(); const found = D.detect();
  assert.equal(found.confident, true);
  const text = D.snapshot(found.blocks).text;
  assert.match(text, /那天清晨/); assert.match(text, /\n\n渡口尽头/);
  assert.equal(text.split('当第一束阳光').length - 1, 1);
  for (const excluded of ['Trang chủ', 'Quảng cáo kiểm thử', 'Văn bản ẩn', 'Nội dung script', 'Điều hướng cuối']) assert.ok(!text.includes(excluded), excluded);
});
test('div/BR pages preserve line breaks without duplicating nested text', () => {
  const { D } = setup('<div id="chapter"><div>' + 'Một đoạn văn dài bên bến sông. '.repeat(8) + '<br>Đoạn tiếp nối.</div><div><p>' + 'Một câu chuyện khác trong buổi sáng. '.repeat(8) + '</p></div></div>');
  const snapshot = D.snapshot(D.detect().blocks); assert.match(snapshot.text, /\nĐoạn tiếp nối/); assert.equal(snapshot.text.split('Đoạn tiếp nối.').length - 1, 1);
});
test('empty and navigation-only pages do not auto-select a chapter', () => {
  assert.equal(setup('<nav>' + 'menu '.repeat(100) + '</nav>').D.detect().confident, false);
  assert.equal(setup('<p>Ngắn.</p>').D.detect().confident, false);
});
test('snapshot invalidates text edits, inserted prose, rerender, hiding and reordering', () => {
  for (const change of [
    (doc, b) => { b[0].nodes[0].textContent += ' thay đổi'; },
    (doc, b) => { b[0].element.append(' thêm'); },
    (doc, b) => { const p = doc.createElement('p'); p.textContent = 'Đoạn mới giữa hai đoạn cũ.'; b[1].element.after(p); },
    (doc, b) => { b[0].element.replaceWith(b[0].element.cloneNode(true)); },
    (doc, b) => { b[0].element.hidden = true; },
    (doc, b) => { b.at(-1).element.before(b[0].element); },
  ]) {
    const { D, doc } = setup(); const blocks = D.detect().blocks; const snapshot = D.snapshot(blocks); assert.equal(snapshot.valid(), true); change(doc, blocks); assert.equal(snapshot.valid(), false);
  }
});
test('partial selection clips exact text and ignores menu/hidden content', () => {
  const { D, window, doc } = setup('<nav>menu</nav><article><p>Trước đoạn chọn sau</p><p hidden>ẩn</p><p>Đoạn hai.</p></article>');
  const text = doc.querySelector('p').firstChild, range = doc.createRange(); range.setStart(text, 6); range.setEnd(text, 15);
  window.getSelection().addRange(range);
  const result = D.fromSelection(window.getSelection()); assert.equal(result.text, 'đoạn chọn'); assert.equal(result.valid(), true);
  window.getSelection().removeAllRanges(); assert.throws(() => D.fromSelection(window.getSelection()), /bôi đen/);
});

test('Chinese short dialogue and inline text remain intact inside prose container', () => {
  const { D } = setup('<article><p>' + '河边的人慢慢走向渡口，准备听老人讲故事。'.repeat(15) + '</p><p>“嗯。”</p><p>林<em>安</em>问：“谁？”</p><p>我 <b>也</b> 去。</p></article>');
  const text = D.snapshot(D.detect().blocks).text; assert.ok(text.includes('“嗯。”')); assert.ok(text.includes('林安问：“谁？”')); assert.ok(text.includes('我 也 去。'));
});

test('nested direct text stays in document order and whitespace-only inline nodes survive', () => {
  const { D } = setup('<article><div>开头<span> </span><b>部分</b><p>中间段落。</p>最后部分。</div><div class="ad">广告内容。</div></article>');
  const text = D.snapshot(D.blocks()).text; assert.equal(text, '开头 部分\n\n中间段落。\n\n最后部分。');
});

test('manual selection preserves BRs and snapshots reject inserted/removed separators', () => {
  const { D, doc, window } = setup('<article><div>第一段。<br><br>第二段。</div></article>');
  const element = doc.querySelector('div'), range = doc.createRange(); range.selectNodeContents(element); window.getSelection().addRange(range);
  const chosen = D.fromSelection(window.getSelection()); assert.equal(chosen.text, '第一段。\n\n第二段。');
  const snapshot = D.snapshot(D.blocks()); element.querySelector('br').remove();
  assert.equal(snapshot.valid(), false); assert.equal(chosen.valid(), false);
});

test('closed details include only visible summary, open details include prose', () => {
  const { D, doc } = setup('<article><p>正文。</p><details><summary>更多</summary><p>隐藏的故事。</p></details></article>');
  assert.equal(D.snapshot(D.blocks()).text.includes('隐藏的故事'), false);
  assert.equal(D.snapshot(D.blocks()).text.includes('更多'), true);
  doc.querySelector('details').open = true;
  assert.equal(D.snapshot(D.blocks()).text.includes('隐藏的故事'), true);
});

test('Qidian: số bình luận không lọt vào nguồn và cập nhật UI không làm vùng mất hiệu lực', () => {
  const { D, doc } = setup('<main id="c-123" class="content" data-type="cjk"><p><span class="content-text">第一段正文。</span><span class="review"><span class="review-count">6</span></span></p><p><span class="content-text">第二段正文。</span></p></main>');
  const snapshot = D.snapshot(D.blocks());
  assert.equal(snapshot.text, '第一段正文。\n\n第二段正文。');
  doc.querySelector('.review-count').textContent='7';
  doc.querySelector('p').insertAdjacentHTML('beforeend','<span class="review"><span>评论<br>新评论</span></span>');
  assert.equal(snapshot.valid(),true);
  doc.querySelector('.content-text').firstChild.textContent+='真实修改';
  assert.equal(snapshot.valid(),false);
});
test('UI bị loại ở giữa các đoạn không làm snapshot sai khi cập nhật; chèn đoạn thật vẫn bị chặn', () => {
  const { D, doc } = setup('<article><p>第一段正文。</p><aside>旧提示</aside><p>第二段正文。</p></article>');
  const snapshot=D.snapshot(D.blocks());doc.querySelector('aside').innerHTML='<span>新提示</span><br>';
  assert.equal(snapshot.valid(),true);
  doc.querySelector('aside').insertAdjacentHTML('afterend','<p>新正文。</p>');assert.equal(snapshot.valid(),false);
});
test('Lớp review ngoài container Qidian không loại nhầm nội dung truyện', () => {
  const { D } = setup('<article><p class="review">这是正文，不能删除。</p><p>下一段。</p></article>');
  assert.match(D.snapshot(D.blocks()).text,/这是正文/);
});


test('BR của tooltip/bình luận giữa hai text node không thay xuống dòng truyện', () => {
  const {D,doc}=setup('<main id="c-1" class="content" data-type="cjk"><p>正文<span class="review">提示<br>评论</span><em>继续。</em></p><p>下一段。</p></main>');
  const snap=D.snapshot(D.blocks());assert.equal(snap.text,'正文继续。\n\n下一段。');
  doc.querySelector('.review').append(doc.createElement('br'));assert.equal(snap.valid(),true);
  doc.querySelector('em').before(doc.createElement('br'));assert.equal(snap.valid(),false);
});


test('Xác minh vùng nhỏ không đọc style của hàng nghìn đoạn bên ngoài', () => {
  const {D,doc,window}=setup('<article><p id="first">第一段。</p><p id="last">第二段。</p>'+Array.from({length:1000},(_,i)=>`<p class="outside">Đoạn ngoài ${i}.</p>`).join('')+'</article>');
  const snap=D.snapshot(D.blocks().slice(0,2));
  const style=window.getComputedStyle.bind(window);let outside=0;
  window.getComputedStyle=el=>{if(el.matches('.outside'))outside++;return style(el);};
  assert.equal(snap.valid(),true);assert.equal(outside,0);
  doc.getElementById('first').insertAdjacentHTML('afterend','<p>新正文。</p>');assert.equal(snap.valid(),false);
});

test('Nhận diện dừng trước menu, quảng bá và truyền tống môn cùng container', () => {
  const story = '河边的人慢慢走向渡口，准备听老人讲故事。'.repeat(15);
  for (const footer of [
    '<div><a href="/index">目录</a> <a href="/prev">上一页</a> <a href="/next">下一页</a> <a href="/last">尾页</a></div><p>哦豁，小伙伴们如果觉得52书库不错，记得收藏网址 https://www.52shuku.net/ 或推荐给朋友哦。</p><p>传送门：<a href="/tag">排行榜单</a></p>',
    '<br><br><a href="/index">目录</a> <a href="/next">下一页</a><br>哦豁，小伙伴们如果觉得52书库不错，记得收藏网址。<br>传送门：<a href="/tag">排行榜单</a>',
    '<br><br>哦豁，小伙伴们如果觉得52书库不错，记得收藏网址 https://www.52shuku.net/ 或推荐给朋友哦。<br>传送门：排行榜单',
    '<br><br>传送门：<a href="/tag">排行榜单</a>',
  ]) {
    const { D } = setup(`<div id="chapter">${story}<br>“嗯，谢谢。”${footer}</div>`);
    const found = D.detect(); assert.equal(found.confident, true);
    const snapshot = D.snapshot(found.blocks);
    assert.equal(snapshot.text, `${story}\n“嗯，谢谢。”`);
    assert.equal(snapshot.valid(), true);
    assert.ok(D.snapshot(D.blocks()).text.includes('传送门'), 'vẫn cho phép đặt mốc thủ công vào phần ngoài truyện');
  }
});

test('Không cắt lời thoại nhắc đến menu, URL hoặc lời nhờ giới thiệu trong truyện', () => {
  const story = '河边的人慢慢走向渡口，准备听老人讲故事。'.repeat(15);
  const { D } = setup(`<article><p>${story}</p><p>他说：“请收藏目录，推荐给朋友，下一页还有故事。”</p><p>他写下 https://example.com/，然后关上门。</p><p>“嗯。”</p></article>`);
  const text = D.snapshot(D.detect().blocks).text;
  assert.match(text, /https:\/\/example.com/); assert.ok(text.endsWith('“嗯。”'));
});

test('Quảng bá chia qua inline và BR vẫn bị cắt từ đầu dòng', () => {
  const story = '河边的人慢慢走向渡口，准备听老人讲故事。'.repeat(15);
  for (const footer of [
    '哦豁，<span>小伙伴们如果觉得52</span><b>书库</b>不错，记得<a href="/save">收藏</a>网址。',
    '<span>传送</span>门：<a href="/tags">排行榜单</a>',
    '<a href="/prev"><span>上一</span>页</a> <a href="/next">下一页</a>',
  ]) {
    const { D } = setup(`<div id="chapter">${story}<br>“嗯，谢谢。”<br><br>${footer}<br>更多推荐。</div>`);
    const result = D.snapshot(D.detect().blocks);
    assert.equal(result.text, `${story}\n“嗯，谢谢。”`);
    assert.equal(result.valid(), true);
  }
});

test('Truyện có nhãn truyền tống môn không bị hiểu thành danh sách tag', () => {
  const story = '河边的人慢慢走向渡口，准备听老人讲故事。'.repeat(15);
  for (const format of [
    `<article><p>${story}</p><p>传送门：通往另一世界的道路。</p><p>他走了进去。</p></article>`,
    `<div id="chapter">${story}<br>传送门：<span>通往另一世界的道路。</span><br>他走了进去。</div>`,
  ]) {
    const { D } = setup(format);
    const result = D.snapshot(D.detect().blocks);
    assert.match(result.text, /传送门：通往另一世界的道路。/);
    assert.ok(result.text.endsWith('他走了进去。'));
  }
});
