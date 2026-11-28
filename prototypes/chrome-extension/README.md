# Inkport · extension thử nghiệm

Bảng nổi tiếng Việt nhận diện nội dung chương, tô vùng và mốc đầu/cuối, cho chỉnh vùng rồi dịch tại chỗ qua backend ChatGPT Plus hiện có. Không dùng API trả phí riêng. Extension chỉ gửi nội dung khi bấm **Dịch**.

## Cài và ghép

1. Dùng Node.js 22 trở lên; từ thư mục dự án chạy `node prototypes/chatgpt-plus/server.mjs`. Extension cố định tại `http://127.0.0.1:1455`; giữ cổng mặc định.
2. Mở trang backend, kết nối ChatGPT theo hướng dẫn hiện có. Trong Chrome, mở `chrome://extensions`, bật **Developer mode**, chọn **Load unpacked** và thư mục `prototypes/chrome-extension`.
3. Trong trang backend đã đăng nhập, tạo mã ghép extension. Mở **Extension options** của Inkport, dán mã tạm rồi bấm **Ghép nối**. Mã dùng một lần; khóa ngẫu nhiên được giữ ở trusted storage của extension, không gửi cho content script.
4. Mở một trang chương HTTP(S), bấm biểu tượng Inkport. Không hỗ trợ trang hệ thống Chrome, PDF/canvas/OCR, khóa truy cập hoặc iframe khác nguồn.

## Dùng

- Kiểm tra vùng vàng, mốc **ĐẦU / CUỐI** và ô **Gốc đã chọn**. **Giữ chuột vào nhãn ĐẦU hoặc CUỐI rồi kéo tới từ muốn lấy (kể cả giữa câu)**, thả để xác nhận. Highlight và ô gốc cập nhật trong lúc kéo; Dịch chỉ bật lại sau khi thả. Kéo sát mép trên/dưới để tự cuộn trang hoặc khung đọc. Nhấn **Esc** để hủy và giữ vùng trước kéo. Mốc không đi vượt nhau; kéo một mốc giữ nguyên điểm cắt của mốc còn lại nếu trước đó đã bôi đen. Có thể dùng Tab đến mốc rồi Enter/Space để bật chế độ bấm chọn từ. Nếu chưa đúng, bấm **Chọn mốc đầu/cuối** rồi bấm vào từ trên trang. Mốc đảo bị từ chối. Hoặc bôi đen một đoạn bất kỳ rồi bấm **Lấy vùng bôi đen** để lấy chính phần đó.
- Tự nhận diện lọc điều hướng và lời quảng bá quen thuộc ở rìa vùng truyện. Hai mốc bám theo từ; tiếng Trung dùng bộ tách từ của trình duyệt. Nếu trang lạ vẫn bị lấy thừa, kéo mốc hoặc lấy vùng bôi đen để sửa.
- Chỉnh hướng dẫn, chọn model; nhập tên bộ và **Lưu prompt** để dùng lại. Bấm **Dịch**. Ô bản dịch nhận streaming, có thể sửa và sao chép. **Hủy** giữ phần đã nhận và báo chưa hoàn tất.
- Nội dung trang đổi khiến vùng cũ hết hiệu lực: nhận diện lại trước khi dịch. Tự nhận diện chỉ là gợi ý; không đảm bảo đúng mọi website. Giới hạn thử nghiệm là 30.000 ký tự/lượt.
- Lỗi backend/ghép/phiên/hạn mức giữ nguyên ô gốc, prompt và bản dịch trong bảng hiện tại. Chạy backend, ghép lại hoặc kết nối lại ChatGPT theo lỗi rồi thử lại thủ công. Không tự retry hay mua credit. Đóng bảng hoặc tab hủy yêu cầu đang chạy; **đóng bảng không lưu bản dịch**, hãy sao chép bản cần giữ trước khi đóng.
- Thu gọn bằng **−**, đóng bằng **×** hoặc bấm lại biểu tượng extension. Đóng sẽ gỡ toàn bộ highlight và mốc; không thay văn bản trang.

## Fixture và kiểm thử

Mở `http://127.0.0.1:1455/demo/chapter` khi backend chạy. Đây là **trang kiểm thử**, không phải extension đã cài. Fixture dùng cùng detector/panel; adapter mặc định mô phỏng streaming không gửi mạng. Có chế độ lỗi hạn mức, chậm để thử Hủy, đổi DOM để thử chặn vùng cũ. Chế độ ChatGPT thật chỉ gửi văn bản tự viết sau khi bấm Dịch; hãy mở trang chủ backend trước để có phiên cookie.

```sh
npm ci --prefix prototypes/chrome-extension
npm test --prefix prototypes/chrome-extension
node --test prototypes/chatgpt-plus/*.test.mjs
```

Sau khi cập nhật mã hoặc thư mục dist: vào `chrome://extensions` → bấm nút **Tải lại / Reload** của Inkport, sau đó tải lại trang truyện và mở Inkport. Sao chép bản dịch chưa lưu trước khi tải lại trang. Giữ nguyên thư mục extension đã nạp để giữ khóa ghép và prompt.

Runtime extension cần Chrome 124 trở lên và không cần build/dependency. `happy-dom` chỉ dành cho test. Kiểm thử DOM tự động bao gồm p, div/BR, nested text, navigation/hidden, vùng ngắn/rỗng, selection chính xác và DOM đổi. Kiểm thử service worker mô phỏng Chrome API xác minh nguồn message/port, fixed backend, trusted storage, không lộ khóa, hủy và luồng thiếu done. Fixture trong trình duyệt cho phép kiểm UI; vẫn cần người dùng tự load-unpacked và thử trên website phù hợp để xác minh tích hợp Chrome thật.

## Ranh giới bảo mật

`activeTab`, `scripting`, `storage`; host permission duy nhất loopback cổng 1455. Giao diện production chạy trong iframe chrome-extension origin; script website không đọc được prompt/bản dịch. Content script chỉ giữ vùng gốc/highlight. Worker xác thực port của frame chính HTTP(S) và iframe panel cùng tab; chỉ options đúng URL của extension được ghép. Trước mỗi lượt dịch, worker kiểm lại vùng gốc còn hợp lệ; nút Dịch production đòi thao tác người dùng thật. Không có cầu nối `window.postMessage` từ website. OpenAI token nằm ở backend. Prompt/kết quả được đưa vào textarea/textContent trong iframe, không render HTML trả về. Highlight dùng CSS đóng gói được chèn bởi scripting API; không sửa CSP của website. Pairing không nới cookie/Origin protections của `/api/*`. Không gửi hay lưu bản dịch lên website nguồn.

Kiểm thử tích hợp bổ sung: worker streaming thành công tới panel; lưu hai prompt đồng thời rồi mở lại; lỗi storage không báo lưu giả; giữ draft khi retry lỗi sớm; loại click tổng hợp ở UI production.


Bản 0.1.2 sửa kéo mốc trên Qidian: bỏ UI `review` trong container nội dung Qidian đã nhận diện khỏi nguồn, và xác minh theo văn bản hợp lệ của các đoạn đã chọn. Thay bộ đếm bình luận hoặc UI bị loại không vô hiệu vùng; sửa/chèn/xóa/ẩn/đảo văn bản hoặc thay DOM nguồn vẫn cần nhận diện lại. Fixture có ô **Bình luận động như Qidian** để thử cùng lúc kéo và thay bộ đếm, không dùng nội dung chương Qidian thật.

Bản 0.1.3 cho kéo/bấm hai mốc theo từ ở giữa câu, giữ điểm cắt còn lại, và lọc điều hướng/quảng bá cuối chương kể cả khi chung div/BR hoặc chia qua thẻ inline.
