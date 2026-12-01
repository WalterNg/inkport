<p align="center">
  <img src="assets/readme/wordmark.png" alt="InkPort" width="540">
</p>

<h3 align="center">Dịch truyện ngay trên trang bạn đang đọc.</h3>

<p align="center">
  ChatGPT của bạn. Prompt của bạn. Bản dịch theo cách của bạn.
</p>

<p align="center">
  <a href="https://github.com/WalterNg/inkport/releases/latest/download/InkPort-extension.zip"><img src="https://img.shields.io/badge/Tải-Extension_Chrome-214B3C?style=for-the-badge" alt="Tải Extension Chrome"></a>
</p>

<p align="center">
  <sub>Cài extension vào Chrome — trang hướng dẫn sẽ tự mở để tải ứng dụng InkPort (.exe / .dmg) đúng máy của bạn.</sub>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-preview-A43E35?style=flat-square" alt="Bản dùng thử">
  <img src="https://img.shields.io/badge/desktop-Windows%20%7C%20macOS-214B3C?style=flat-square" alt="Windows và macOS">
  <img src="https://img.shields.io/badge/extension-Chrome-214B3C?style=flat-square" alt="Extension Chrome">
  <img src="https://img.shields.io/badge/connect-ChatGPT-214B3C?style=flat-square" alt="Kết nối ChatGPT">
</p>

<p align="center">
  <a href="#tải-và-cài-đặt"><b>Tải và cài đặt</b></a> ·
  <a href="#cài-đặt-và-kết-nối">Cài đặt</a> ·
  <a href="#bắt-đầu-dịch">Cách sử dụng</a> ·
  <a href="#góp-ý-và-báo-lỗi">Góp ý</a>
</p>

<p align="center">
  <img src="assets/readme/preview.png" alt="Preview ứng dụng InkPort trên máy tính và bảng dịch trong extension Chrome" width="1200">
</p>

<p align="center">
  <sub>Giao diện desktop và extension với dữ liệu thử. Model thực tế phụ thuộc vào tài khoản của bạn.</sub>
</p>

---

InkPort giúp bạn dịch truyện Trung–Việt mà bớt phải chuyển tab, sao chép và dán qua lại. Chọn nội dung chương, áp dụng prompt riêng, rồi đọc và chỉnh sửa bản dịch ngay trên trang.

## Từ chương gốc đến bản dịch

| Chọn đúng nội dung | Dịch theo ý bạn | Đọc và chỉnh sửa |
| --- | --- | --- |
| Tự gợi ý vùng chương, tô sáng trên trang và cho kéo mốc đầu/cuối đến đoạn cần lấy. | Lưu prompt riêng, chọn model từ kết nối ChatGPT và nhận bản dịch dần khi đang dịch. | Sửa và sao chép ngay trong bảng dịch; có thể hủy và giữ phần kết quả đã nhận. |

## Tải và cài đặt

1. Bấm **Tải Extension Chrome** ở đầu trang để tải [InkPort-extension.zip](https://github.com/WalterNg/inkport/releases/latest/download/InkPort-extension.zip) và giải nén vào một thư mục cố định trên máy.
2. Mở `chrome://extensions` trên Chrome (cần Chrome 124 trở lên), bật **Developer mode / Chế độ dành cho nhà phát triển**, bấm **Load unpacked / Tải tiện ích đã giải nén** và chọn thư mục `chrome-extension` vừa giải nén.
3. Trang hướng dẫn 3 bước của InkPort sẽ **tự mở trong Chrome**:
   - **Bước 1:** Tải và mở ứng dụng InkPort ([Windows x64 `.exe`](https://github.com/WalterNg/inkport/releases/latest/download/InkPort-Windows-x64.exe) hoặc [macOS Apple Silicon `.dmg`](https://github.com/WalterNg/inkport/releases/latest/download/InkPort-macOS-arm64.dmg)) — trang hướng dẫn tự phát hiện ngay khi ứng dụng đang chạy.
   - **Bước 2:** Bấm **Đăng nhập ChatGPT** trong ứng dụng InkPort bằng trình duyệt.
   - **Bước 3:** Bấm **Ghép extension → Tạo mã ghép** (mã được tự động sao chép), dán vào Chrome và bấm **Ghép nối**.

macOS chỉ hỗ trợ **Apple Silicon (M1 trở lên)**. Bạn cũng có thể mở [tất cả bản phát hành](https://github.com/WalterNg/inkport/releases) để xem file checksum `SHA256SUMS.txt`.

> Bộ cài thử nghiệm hiện chưa ký số; bản macOS chưa notarize. Hệ điều hành có thể hiển thị cảnh báo khi cài hoặc mở. Chỉ sử dụng file từ bản phát hành bạn tin cậy. InkPort hiện chưa tự động cập nhật.

## Cài đặt và kết nối

Giữ ứng dụng InkPort chạy trong lúc dùng extension. Đóng cửa sổ vẫn giữ InkPort chạy nền ở khay hệ thống hoặc thanh menu; chọn **Thoát** để dừng ứng dụng. Bạn không cần nhập mật khẩu ChatGPT trực tiếp vào InkPort hoặc cung cấp API key.

> Khả năng dịch phụ thuộc vào quyền sử dụng của tài khoản, ứng dụng và model. Đăng nhập thành công chưa bảo đảm tài khoản được phép gọi dịch. Hạn mức ChatGPT vẫn áp dụng; InkPort không cung cấp lượt dịch không giới hạn.

## Bắt đầu dịch

1. Mở trang chương truyện và bấm biểu tượng InkPort trên thanh công cụ Chrome.
2. Kiểm tra vùng được tô sáng; kéo mốc đầu/cuối nếu cần chỉnh đoạn nguồn.
3. Chọn prompt và model, rồi bấm **Dịch**.
4. Đọc, chỉnh sửa và sao chép bản dịch khi cần.

InkPort chỉ gửi yêu cầu dịch khi bạn bấm **Dịch**. Nếu nội dung trang thay đổi, vùng nguồn sẽ được cập nhật; hãy kiểm tra lại trước khi dịch tiếp.

**Hãy sao chép bản dịch cần giữ trước khi đóng bảng hoặc tải lại trang. Bản dùng thử hiện chưa lưu lịch sử bản dịch.**

## Dữ liệu và quyền riêng tư

- Nội dung bạn chọn cùng prompt được gửi tới OpenAI khi bắt đầu dịch.
- Token đăng nhập được giữ và mã hóa trên máy trong ứng dụng InkPort; không gửi tới extension hoặc máy chủ InkPort.
- Prompt mẫu được lưu cục bộ trong Chrome.
- Bản dịch hiện chưa được lưu thành lịch sử; hãy sao chép phần cần giữ trước khi đóng bảng.

## Giới hạn của bản dùng thử

- Hỗ trợ trang web HTTP(S) có nội dung văn bản đọc được; chưa hỗ trợ PDF, nội dung dạng ảnh hoặc OCR.
- Nhận diện chương có thể chưa đúng trên một số website; bạn có thể chỉnh vùng bằng hai mốc đầu/cuối.
- Giới hạn hiện tại là **30.000 ký tự mỗi lượt dịch**.
- Chưa có lịch sử bản dịch, đồng bộ dữ liệu hoặc tự động cập nhật bộ cài.
- Chất lượng, tốc độ và khả năng chọn model phụ thuộc vào kết nối ChatGPT của bạn. Bản dịch cần được đọc và kiểm tra lại.

Chỉ dịch và sử dụng nội dung mà bạn có quyền sử dụng. InkPort không hỗ trợ vượt khóa truy cập của website.

## Khi gặp lỗi

| Tình huống | Cách xử lý |
| --- | --- |
| Extension không kết nối được | Kiểm tra InkPort đang chạy và extension đã ghép nối. |
| Phiên ChatGPT hết hạn hoặc bị thu hồi | Mở InkPort và làm theo hướng dẫn kết nối lại. |
| Tài khoản chưa được cấp quyền hoặc hết hạn mức | Kiểm tra thông báo trong ứng dụng; chờ hạn mức phục hồi hoặc kiểm tra quyền tài khoản. |
| Vùng chương lấy chưa đúng | Kéo hai mốc đầu/cuối và kiểm tra ô gốc trước khi dịch. |
| Không hoạt động trên trang hệ thống Chrome | Thử trên trang chương truyện HTTP(S) thông thường. |

Khi cập nhật extension, hãy giữ nguyên thư mục đã nạp, thay nội dung bằng bản mới rồi bấm **Reload / Tải lại** trong `chrome://extensions`. Sao lưu prompt quan trọng trước khi đổi thư mục hoặc gỡ extension.

## Góp ý và báo lỗi

InkPort đang ở giai đoạn dùng thử. Nếu có chỗ khó dùng, vùng chương nhận sai hoặc ý tưởng cải thiện, hãy mở một **Issue** trong repository này và cho biết:

- Bạn muốn làm gì và lỗi xuất hiện ở bước nào.
- Phiên bản InkPort, phiên bản extension, hệ điều hành và phiên bản Chrome.
- Địa chỉ trang gặp lỗi nếu có thể chia sẻ công khai.
- Thông báo lỗi hoặc ảnh chụp đã che thông tin cá nhân.

**Không đăng mật khẩu, token, mã ghép nối hoặc file thông tin đăng nhập lên Issue.** Với nội dung riêng tư, hãy mô tả bằng đoạn mẫu thay thế.

Liên hệ: [sutylong@gmail.com](mailto:sutylong@gmail.com).

## Chạy từ mã nguồn

Cài Node.js 24 và npm, rồi chạy tại thư mục gốc repository:

```sh
npm ci
npm test
npm start
```

Đóng gói extension bằng `npm run package:extension`; đóng gói ứng dụng bằng `npm run package:mac` trên macOS hoặc `npm run package:win` trên Windows. Bộ cài và ZIP nằm trong `dist/releases`. Để nạp extension trực tiếp từ bản build, làm theo bước **Load unpacked** ở trên và chọn thư mục `dist/inkport-extension`.

Dependency build dùng `@electron/asar` đã vá và override `minimatch` 9/10 lên 11.0.1 để xử lý cảnh báo bảo mật trong `electron-builder` và `@electron/universal`. Giữ override cho tới khi dependency upstream dùng phiên bản đã vá, rồi chạy lại audit và kiểm tra đóng gói trước khi bỏ.

Người duy trì xem [hướng dẫn phát hành](.github/RELEASING.md) để tạo phiên bản mới. GitHub Actions được giữ lại để tự build Windows/macOS và đính kèm bộ cài vào Releases; người dùng tải trực tiếp bằng các nút ở đầu trang.

---

<p align="center">
  <b>InkPort · Bớt thao tác, thêm thời gian cho bản dịch.</b>
</p>

<p align="center">
  <sub>Repository này chứa mã nguồn InkPort, phân phối bộ cài và nhận phản hồi.<br>InkPort là sản phẩm độc lập, không phải ứng dụng chính thức của OpenAI.</sub>
</p>
