# Chính sách quyền riêng tư — InkPort

*Cập nhật lần cuối: 01/12/2026*

InkPort là công cụ độc lập giúp dịch truyện chữ và truyện tranh ngay trên trình duyệt Chrome thông qua ứng dụng máy tính InkPort chạy cục bộ. InkPort **không phải** là sản phẩm chính thức của OpenAI và không có liên kết với OpenAI.

---

## 1. Dữ liệu InkPort xử lý

### Nội dung trang web được bạn chọn để dịch
- Extension **chỉ** đọc nội dung trang hiện tại khi bạn chủ động bấm biểu tượng InkPort trên thanh công cụ hoặc dùng menu chuột phải để chỉnh vùng chọn.
- Khi bạn bấm **Dịch**, đoạn văn bản hoặc vùng ảnh truyện bạn đã chọn cùng prompt dịch được gửi tới ứng dụng InkPort chạy cục bộ trên máy bạn (`http://127.0.0.1:1455`), và từ đó gửi trực tiếp tới OpenAI bằng phiên đăng nhập ChatGPT của chính bạn để tạo bản dịch.
- InkPort **không** tự động thu thập lịch sử duyệt web, không đọc nội dung ở các tab khác và không gửi dữ liệu khi bạn chưa bấm **Dịch**.

### Dữ liệu lưu cục bộ trên máy của bạn
- **Prompt mẫu:** được lưu cục bộ trong `chrome.storage.local` trên trình duyệt Chrome của bạn.
- **Khóa ghép nối cục bộ (pairing key):** dùng để xác thực giữa extension Chrome và ứng dụng InkPort chạy tại `127.0.0.1:1455`, được lưu cục bộ trong `chrome.storage.local`.
- **Token đăng nhập ChatGPT:** được giữ và mã hóa cục bộ trong ứng dụng máy tính InkPort; không gửi tới extension và không gửi tới bất kỳ máy chủ nào của InkPort.
- **Bản dịch:** hiện không được lưu thành lịch sử và không đồng bộ lên máy chủ bên ngoài.

---

## 2. Chia sẻ dữ liệu & Máy chủ bên thứ ba

- InkPort **không vận hành máy chủ thu thập dữ liệu người dùng**, không theo dõi (analytics/tracking), không chèn quảng cáo và không bán hoặc chia sẻ dữ liệu người dùng cho bên thứ ba.
- Bên thứ ba duy nhất nhận nội dung bạn chọn dịch là **OpenAI** (khi bạn chủ động yêu cầu dịch thông qua phiên ChatGPT của chính bạn). Việc xử lý dữ liệu bởi OpenAI tuân theo [Chính sách quyền riêng tư của OpenAI](https://openai.com/policies/privacy-policy).

---

## 3. Quyền truy cập của Chrome Extension

- `activeTab` và `scripting`: đọc nội dung chương và hiển thị bảng dịch trên tab đang mở khi bạn chủ động kích hoạt InkPort.
- `storage`: lưu cục bộ prompt mẫu và khóa ghép nối với ứng dụng máy tính InkPort.
- `contextMenus`: cung cấp tùy chọn chuột phải để đặt mốc đầu/cuối vùng chương cần dịch.
- `http://127.0.0.1:1455/*`: giao tiếp cục bộ với ứng dụng máy tính InkPort đang chạy trên chính thiết bị của bạn.

---

## 4. Xóa dữ liệu & Liên hệ

- Bạn có thể xóa khóa ghép nối bất cứ lúc nào trong trang Cài đặt extension (**Quên khóa trên trình duyệt này**) hoặc bấm **Hủy ghép** trong ứng dụng InkPort.
- Gỡ cài đặt extension sẽ xóa toàn bộ dữ liệu lưu trong `chrome.storage.local`.
- Mọi thắc mắc về quyền riêng tư, vui lòng liên hệ [sutylong@gmail.com](mailto:sutylong@gmail.com) hoặc mở Issue tại [github.com/WalterNg/inkport/issues](https://github.com/WalterNg/inkport/issues).

---

# Privacy Policy — InkPort (English Summary)

*Last updated: December 1, 2026*

InkPort is an independent Chrome extension and local desktop companion app for translating web novels and comics in place. InkPort is **not** affiliated with or endorsed by OpenAI.

- **What data is processed:** Only when you explicitly activate InkPort and click **Translate**, the selected chapter text or comic panel images and your prompt are sent to the local InkPort desktop companion app (`http://127.0.0.1:1455`) and forwarded to OpenAI using your own ChatGPT session to generate the translation.
- **Local storage only:** Custom prompts and the local companion pairing key are stored locally in `chrome.storage.local`. ChatGPT session tokens are encrypted locally in the InkPort desktop app and are never sent to the extension or to any InkPort server.
- **No tracking or data selling:** InkPort operates no analytics, ads, or remote data-collection servers. User data is never sold or transferred for purposes unrelated to the extension's single translation purpose, in compliance with the Chrome Web Store User Data Policy (including Limited Use requirements).
- **Data deletion & contact:** You can revoke pairing or clear local extension storage at any time via the extension options or by uninstalling the extension. Contact: [sutylong@gmail.com](mailto:sutylong@gmail.com).
