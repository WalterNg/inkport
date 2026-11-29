# Inkport · extension thử nghiệm

Bảng nổi tiếng Việt nhận diện nội dung chương, tô vùng và mốc đầu/cuối, cho chỉnh vùng rồi dịch tại chỗ qua backend ChatGPT Plus hiện có. Không dùng API trả phí riêng. Extension chỉ gửi nội dung khi bấm **Dịch**.

## Cài và ghép

1. Cài và mở [ứng dụng Inkport](../desktop/README.md) trên Windows/macOS, bấm Đăng nhập ChatGPT. Chỉ trang đăng nhập mở trong trình duyệt. Không cần Node/Terminal để dùng.
2. Trong Chrome mở `chrome://extensions`, bật **Developer mode**, chọn **Load unpacked** và thư mục giải nén ZIP extension có manifest tại gốc. Nếu đang dùng `dist/inkport-extension`, giữ đường dẫn đó và Reload để giữ prompt/ID.
3. Trong cửa sổ Inkport bấm **Tạo mã ghép**. Mở **Extension options**, dán mã tạm và bấm **Ghép nối**. Mã dùng một lần; khóa ngẫu nhiên chỉ giữ ở trusted storage.
4. Mở trang chương HTTP(S), bấm biểu tượng Inkport. Không hỗ trợ trang hệ thống Chrome, PDF/canvas/OCR, khóa truy cập hoặc iframe khác nguồn. Khi gặp lỗi nền, mở ứng dụng Inkport để kiểm trạng thái.

## Dùng

- Mở InkPort trên trang trước, rồi **chuột phải vào một từ trong văn bản gốc → InkPort → Chuyển Đầu đến đây / Chuyển Cuối đến đây**. Mốc tới đầu/cuối của cùng từ, giữ nguyên mốc đối diện; có thể đặt liên tiếp, kể cả khi nhãn ĐẦU/CUỐI đang nằm trên từ cần chọn; vùng vàng và ô gốc cập nhật ngay, không tự dịch. Mốc đảo bị từ chối. Chỉ mục tiêu nguồn hợp lệ trong frame chính của tab đang mở InkPort mới áp dụng; khoảng trống, ô nhập, giao diện InkPort, iframe và nguồn đã thay đổi không đổi vùng. Đây là menu native của Chrome; Chrome hiển thị nhóm/icon extension theo giao diện của trình duyệt, không phải menu DOM của trang.

- Kiểm tra vùng vàng, mốc **ĐẦU / CUỐI** và ô **Gốc đã chọn**. **Giữ chuột vào nhãn ĐẦU hoặc CUỐI rồi kéo tới từ muốn lấy (kể cả giữa câu)**, thả để xác nhận. Highlight và ô gốc cập nhật trong lúc kéo; Dịch chỉ bật lại sau khi thả. Kéo sát mép trên/dưới để tự cuộn trang hoặc khung đọc. Nhấn **Esc** để hủy và giữ vùng trước kéo. Mốc không đi vượt nhau; kéo một mốc giữ nguyên điểm cắt của mốc còn lại nếu trước đó đã bôi đen. Có thể dùng Tab đến mốc rồi Enter/Space để bật chế độ bấm chọn từ. Kéo hai mốc để chỉnh vùng lấy; mốc đảo bị từ chối.
- Tự nhận diện lọc điều hướng và lời quảng bá quen thuộc ở rìa vùng truyện. Hai mốc bám theo từ; tiếng Trung dùng bộ tách từ của trình duyệt. Nếu trang lạ vẫn bị lấy thừa, kéo mốc để sửa.
- Ở trang **Dịch chương**, chọn prompt và model rồi bấm **Dịch**. Hover hoặc focus vào dropdown prompt để xem tên in đậm và nội dung mẫu. Bấm **Xem thêm prompt ->** để mở **Cài đặt**, đặt tên và nội dung rồi **Tạo prompt mẫu**; mẫu đã tạo có thể cập nhật và được giữ khi mở lại extension. Prompt từ bản trước vẫn dùng được.
- Thanh tiến trình chạy trong lúc chờ/nhận bản dịch, đầy khi hoàn tất và dừng khi hủy/lỗi. Luồng không cung cấp tổng độ dài nên không hiển thị phần trăm ước đoán. Dưới bản dịch có số ký tự, cập nhật khi streaming hoặc sửa tay.
- Bản gốc và bản dịch chỉ có ô văn bản; nút copy dạng icon nằm trong góc phải ô, hiện khi hover hoặc focus (luôn hiện trên thiết bị cảm ứng). Bản dịch nhận streaming, có thể sửa và sao chép. **Hủy** giữ phần đã nhận và báo chưa hoàn tất.
- Nội dung trang đổi (kể cả khi dùng Google Dịch): Inkport vô hiệu vùng cũ rồi tự đọc lại sau khi trang ngừng thay đổi một nhịp. Kiểm tra bản gốc và vùng vàng mới trước khi bấm **Dịch**; không có nút nhận diện lại và không tự gửi dịch. Nếu đang dịch, lượt cũ bị hủy và giữ phần bản dịch đã nhận. Prompt, model và bản dịch đang sửa được giữ nguyên. Tự nhận diện chỉ là gợi ý; không đảm bảo đúng mọi website. Giới hạn thử nghiệm là 30.000 ký tự/lượt.
- Lỗi backend/ghép/phiên/hạn mức giữ nguyên ô gốc, prompt và bản dịch trong bảng hiện tại. Chạy backend, ghép lại hoặc kết nối lại ChatGPT theo lỗi rồi thử lại thủ công. Không tự retry hay mua credit. Đóng bảng hoặc tab hủy yêu cầu đang chạy; **đóng bảng không lưu bản dịch**, hãy sao chép bản cần giữ trước khi đóng.
- Thu gọn bằng **−**, đóng bằng **×** hoặc bấm lại biểu tượng extension. Đóng sẽ gỡ toàn bộ highlight, mốc và lớp phủ; văn bản nguồn được giữ nguyên.

## Fixture và kiểm thử

Dành cho phát triển: chạy `node packages/backend/server.mjs` rồi mở `http://127.0.0.1:1455/demo/chapter`. Companion không phục vụ fixture hoặc web admin; dừng companion trước khi dùng backend phát triển trên cùng cổng. Đây là **trang kiểm thử**, không phải extension đã cài. Fixture dùng cùng detector/panel; adapter mặc định mô phỏng streaming không gửi mạng. Có chế độ lỗi hạn mức, chậm để thử Tạm dừng / Dịch tiếp, đổi DOM để thử chặn vùng cũ và tự cập nhật. Chế độ ChatGPT thật chỉ gửi văn bản tự viết sau khi bấm Dịch; hãy mở trang chủ backend trước để có phiên cookie.

```sh
npm ci
npm test --workspace @inkport/extension
npm test --workspace @inkport/backend
```

Sau khi cập nhật mã hoặc thư mục dist: vào `chrome://extensions` → bấm nút **Tải lại / Reload** của Inkport, sau đó tải lại trang truyện và mở Inkport. Sao chép bản dịch chưa lưu trước khi tải lại trang. Giữ nguyên thư mục extension đã nạp để giữ khóa ghép và prompt.

Runtime extension cần Chrome 124 trở lên và không cần build/dependency. `happy-dom` chỉ dành cho test. Kiểm thử DOM tự động bao gồm p, div/BR, nested text, navigation/hidden, vùng ngắn/rỗng, selection chính xác và DOM đổi. Kiểm thử service worker mô phỏng Chrome API xác minh nguồn message/port, fixed backend, trusted storage, không lộ khóa, hủy và luồng thiếu done. Fixture trong trình duyệt cho phép kiểm UI; vẫn cần người dùng tự load-unpacked và thử trên website phù hợp để xác minh tích hợp Chrome thật.

## Ranh giới bảo mật

`activeTab`, `scripting`, `storage`, `contextMenus`; host permission duy nhất loopback cổng 1455. Giao diện production chạy trong iframe chrome-extension origin; script website không đọc được prompt và bản dịch trong bảng. Chế độ đọc trên trang đưa bản dịch vào DOM để hiển thị lớp phủ, nên script website có thể đọc phần bản dịch đó. Content script giữ vùng gốc/highlight và các đoạn dịch đã hoàn chỉnh khi bật lớp phủ. Worker xác thực port của frame chính HTTP(S) và iframe panel cùng tab; chỉ options đúng URL của extension được ghép. Trước mỗi lượt dịch, worker kiểm lại vùng gốc còn hợp lệ; nút Dịch production đòi thao tác người dùng thật. Không có cầu nối `window.postMessage` từ website. OpenAI token nằm ở backend. Prompt/kết quả được đưa vào textarea/textContent trong iframe, không render HTML trả về. Highlight dùng CSS đóng gói được chèn bởi scripting API; không sửa CSP của website. Pairing không nới cookie/Origin protections của `/api/*`. Inkport không chủ động gửi bản dịch lên máy chủ hoặc lưu vào storage của website nguồn; website vẫn có thể đọc bản dịch đang phủ trong DOM.

Kiểm thử tích hợp bổ sung: worker streaming thành công tới panel; lưu hai prompt đồng thời rồi mở lại; lỗi storage không báo lưu giả; giữ draft khi retry lỗi sớm; loại click tổng hợp ở UI production.


Bản 0.1.2 sửa kéo mốc trên Qidian: bỏ UI `review` trong container nội dung Qidian đã nhận diện khỏi nguồn, và xác minh theo văn bản hợp lệ của các đoạn đã chọn. Thay bộ đếm bình luận hoặc UI bị loại không vô hiệu vùng; sửa/chèn/xóa/ẩn/đảo văn bản hoặc thay DOM nguồn sẽ làm vùng nguồn tự cập nhật. Fixture có ô **Bình luận động như Qidian** để thử cùng lúc kéo và thay bộ đếm, không dùng nội dung chương Qidian thật.

Bản 0.1.3 cho kéo/bấm hai mốc theo từ ở giữa câu, giữ điểm cắt còn lại, và lọc điều hướng/quảng bá cuối chương kể cả khi chung div/BR hoặc chia qua thẻ inline.


### Đọc bản dịch trên trang

Trong thanh đầu bảng, chọn biểu tượng **lớp phủ · Dịch trực tiếp** để tự thu gọn extension. Bấm **Dịch** trên thanh; nút chuyển thành **Tạm dừng** khi đang chạy, **Đang dừng…** trong lúc chờ hủy request, rồi **Dịch tiếp**. Tiến độ đếm tổng số đoạn hoàn chỉnh của phiên. Tạm dừng giữ nguyên nguồn, overlay/spacer đã xong và bản dịch trong bảng; dịch tiếp chỉ gửi các đoạn còn lại, làm lại nguyên đoạn dở. Có thể dừng/tiếp tục nhiều lần. Khi đủ đoạn, tiếp tục sẽ hoàn tất mà không gọi AI thêm; nút **Đã dịch xong** không chạy lại.

Nút **+** mở bảng cấu hình. Prompt/model bị khóa trong phiên để các lượt dùng cùng cấu hình. Lỗi mạng hoặc cấu trúc vẫn giữ các đoạn đã xác minh; bấm **Dịch tiếp** để thử lại thủ công. Không tự retry. **Đóng và mở lại Inkport để bắt đầu lại từ đầu**; không có nút dịch lại. Phiên chỉ nằm trong tab hiện tại, không lưu qua reload/đóng. Đổi nguồn hoặc vùng chọn (kể cả nội dung giống nhưng DOM/vùng khác), chuyển chế độ hoặc xóa overlay sẽ hủy phiên cũ; lượt mới chỉ bắt đầu khi bấm **Dịch**. Chọn biểu tượng **trang văn bản · Dịch văn bản** để mở lại bảng đầy đủ; chế độ văn bản vẫn dùng nút **Hủy**. Biểu tượng truyện tranh chưa có chức năng. Giới hạn nguồn là 30.000 ký tự. Mỗi đoạn chỉ xuất hiện khi đủ mã và định dạng; bảng giữ văn bản sạch để sửa/sao chép.

Độ che nền hiện số phần trăm bên cạnh slider, chỉ thay độ trong của nền, chữ vẫn rõ. Chế độ trực tiếp ẩn hai ô văn bản trong bảng. **Xem bản gốc** khôi phục chiều cao gốc tạm thời; Chuyển chế độ theo cả hai chiều sẽ xóa bản dịch, tiến độ và thông báo của chế độ trước; rời Dịch trực tiếp cũng gỡ lớp phủ; nguồn và cấu hình vẫn giữ để bắt đầu lượt mới. Khi có kết quả hoặc tiến trình và hover nút đổi sang chế độ khác, tooltip vàng nhắc mất tiến trình/bản dịch; bấm sẽ chuyển ngay, không có popup xác nhận; đóng bảng dọn node/listener của Inkport. Nguồn không bị thay hoặc bọc lại. Vùng chọn cắt giữa đoạn giữ phần trước/sau bằng văn bản gốc tại chỗ, không gửi phần ngoài vùng chọn để dịch. Định dạng hỗ trợ tiêu đề, đậm/nghiêng, căn lề/thụt đầu dòng, BR và đoạn div. Bản dịch dài thêm chiều cao bằng spacer riêng.

**Website có thể đọc bản dịch trong DOM của trang.** Không đưa token hay prompt vào DOM website. Lớp phủ không bảo đảm mọi bố cục web (nhất là nhiều cột, transform và vị trí cố định), cũng không bảo đảm ngữ nghĩa bản dịch. Chế độ ô văn bản vẫn có sẵn. Fixture `/demo/chapter` có chế độ lỗi mã đoạn và streaming chậm để kiểm tra tạm dừng và dịch tiếp; không gửi mạng trừ khi chọn kết nối thật và bấm Dịch.

Giữ chuột liên tục trên cùng đoạn dịch **2,5 giây** để so sánh. Vòng tròn tiến độ kèm nhãn **So sánh** xuất hiện cạnh con trỏ ngay khi hover và chạy đầy trong thời gian chờ; di chuyển trong cùng đoạn không đặt lại tiến độ, rời đoạn sẽ hủy chỉ báo. Khung nâng nhẹ lên 16px, bản dịch ở trên và bản gốc ở dưới; nền xung quanh được làm mờ. Đoạn dài có thể cuộn trong khung. Rời vùng, cuộn trang, nhấn **Escape**, đổi tab hoặc ẩn/đóng lớp phủ sẽ kết thúc so sánh. Lướt nhanh, thao tác kéo và chạm không kích hoạt.
