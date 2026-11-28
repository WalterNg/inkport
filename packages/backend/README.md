# Backend Inkport — OAuth và dịch cục bộ

Backend độc lập Electron. Người dùng thông thường cài [ứng dụng Inkport](../../apps/desktop/README.md); UI web bên dưới chỉ dành cho kiểm thử phát triển, không được mở trong companion.

## Chạy

Cần Node.js 22 trở lên; không cần cài package.

```sh
node server.mjs
```

Mở `http://127.0.0.1:1455`, bấm **Continue with ChatGPT**, đăng nhập trên trang OpenAI và xem quyền được yêu cầu. Sau khi quay về Inkport, chọn model và bấm **Dịch đoạn này**. Có thể đặt `INKPORT_PORT=1456` nếu cổng mặc định đang bận. Chương trình chỉ lắng nghe trên máy cục bộ.

Luồng này dùng OAuth **Sign in with ChatGPT → ChatGPT plan usage → Responses API**, không cần API key hay đọc phiên ChatGPT trong trình duyệt. Chương trình không dùng thông tin xác thực Codex có sẵn. Codex App Server không bắt buộc cho phép thử một yêu cầu văn bản; có thể bổ sung khi cần quản lý thread.

## Giới hạn và dữ liệu

- Tài khoản và ứng dụng phải được OpenAI cấp quyền `chatgpt.tokens.use.direct`; đăng nhập được chưa đồng nghĩa gọi dịch được. Plus không bảo đảm quyền cho mọi client riêng tư.
- Không cấu hình API key, chuyển đường thanh toán hay tự mua credit. Khi bị từ chối/quá hạn mức, hiển thị lỗi và dừng. Hạn mức của subscription vẫn áp dụng.
- Kết quả chỉ được đánh dấu hoàn tất khi nhận sự kiện `response.completed`. Đoạn mẫu là văn bản viết riêng cho thử nghiệm.
- Tự gia hạn access token khi còn dưới 30 giây hoặc đã hết hạn, lúc mở bảng, tải model hoặc bắt đầu dịch. Không cần đăng nhập lại khi refresh token còn hợp lệ. Token xoay vòng được lưu lại; các tab dùng chung một yêu cầu gia hạn. Không có timer gia hạn lúc bỏ máy và không tự gửi lại lượt dịch. Chưa hỗ trợ nhiều tài khoản hay lịch sử bản dịch.
- Lỗi mạng khi gia hạn: giữ phiên, chờ 30 giây rồi bấm **Tải lại model** trên trang này hoặc **Kết nối lại** trong extension. Nếu refresh token bị thu hồi/hết hiệu lực, bấm **Kết nối lại ChatGPT** để đăng nhập lại. Gia hạn không tăng hạn mức Plus.
- Thông tin kết nối được lưu trong `.local/connection.json` (quyền `0600`); thư mục `.local` có quyền `0700`. Không chia sẻ, đưa vào Git hay đính kèm file này. Token không trả cho giao diện và không ghi log.
- Muốn thu hồi kết nối, vào ChatGPT Settings để ngắt quyền của Inkport. Đóng chương trình và xóa file `.local/connection.json` nếu muốn bỏ bản lưu trên máy. `host.json` chỉ chứa định danh cài đặt, không phải mật khẩu.
- Nội dung dịch được gửi tới OpenAI. Bản dịch/prompt không lưu vào file. Máy chủ luôn yêu cầu `store: false`, `stream: true`; điều này không phải cam kết miễn mọi lưu giữ dữ liệu theo chính sách dịch vụ.
- Không có chức năng lấy chương, highlight hay đăng truyện trong bản thử này.

## Kiểm tra

```sh
node --test *.test.mjs
```

Kiểm thử dùng chữ ký và phản hồi giả lập, không dùng tài khoản thật hay hạn mức Plus. Cần một lượt đăng nhập và dịch thực tế để xác nhận quyền/khả năng hoạt động; kiểm thử giả lập không chứng minh điều đó.

## Tài liệu chính thức

- [Đăng ký và đăng nhập](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)
- [Model và gọi dịch vụ](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)
- [Điều kiện ứng dụng](https://developers.openai.com/siwc/quickstart)
- [Giới hạn bản preview](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)
- [Codex App Server với ChatGPT plan usage](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server)

## Kết quả thử thực tế — 27/11/2026

Người dùng đăng nhập thành công bằng tài khoản Plus và cấp quyền dùng hạn mức ChatGPT. Đã gọi dịch từ giao diện với GPT-6.1-Sol: đoạn mẫu trả đủ 4 đoạn tiếng Việt, tên Lâm An đúng prompt, không có lời dẫn thừa. Lượt xác minh ghi nhận 174 token vào và 117 token ra. Không dùng API key thanh toán riêng. Đây là bằng chứng cho tài khoản/client ở thời điểm thử, chưa phải cam kết hỗ trợ mọi tài khoản hoặc dung lượng dịch mỗi ngày.

## Bản thử extension

Extension tại `../../apps/extension` nối với chương trình này qua khóa ghép riêng. Tạo mã bằng nút **Tạo mã ghép extension** trên trang chính, rồi nhập mã trong options của extension. [Hướng dẫn cài và dùng](../../apps/extension/README.md). [Trang chương kiểm thử](http://127.0.0.1:1455/demo/chapter) dùng cùng bộ nhận diện/bảng dịch; chưa đồng nghĩa extension được cài trong Chrome. Token OpenAI không chuyển sang extension.
