# Inkport trên máy bạn

Inkport là ứng dụng Windows/macOS có cửa sổ thiết lập riêng và biểu tượng trên thanh hệ thống. Máy người dùng không cần Node, npm hoặc Terminal.

## Cài và bắt đầu

1. Tải `InkPort-Windows-x64.zip` hoặc `InkPort-macOS-arm64.zip` (Apple Silicon, M1 trở lên), rồi giải nén một lần. Gói đã kèm bộ cài, thư mục `chrome-extension` và `HUONG-DAN.txt`. Mac Intel không được hỗ trợ. Đây là **build chưa ký và chưa notarize**. Windows có thể hiển thị cảnh báo nhà phát hành chưa xác định; macOS có thể yêu cầu cho phép mở trong Cài đặt hệ thống → Quyền riêng tư & Bảo mật. Chỉ mở bản nhận từ nguồn bạn tin cậy. Chưa có cập nhật binary tự động.
2. Trong thư mục đã giải nén, Windows mở bộ cài `.exe` theo tài khoản hiện tại; macOS mở `.dmg`, kéo Inkport vào Applications rồi mở Inkport.
3. Trong Inkport, bấm **Đăng nhập ChatGPT**. Chỉ màn hình đăng nhập mở bằng trình duyệt mặc định. Khi trình duyệt báo hoàn tất, trở lại cửa sổ Inkport để kiểm tra quyền và trạng thái phiên.
4. Trong Chrome mở trang Extensions, bật Developer mode, chọn Load unpacked và chọn thư mục `chrome-extension` có sẵn trong gói, với `manifest.json` ngay bên trong. Không cần tải thêm hoặc giải nén extension. Extension chưa phát hành trên Chrome Web Store.
5. Trong ứng dụng Inkport bấm **Tạo mã ghép**. Mở Tùy chọn extension, dán mã và bấm **Ghép nối**. Mã dùng một lần, hết hạn sau 10 phút.
6. Mở trang chương truyện HTTP(S), bấm biểu tượng extension, kiểm tra vùng nguyên tác và prompt, chọn model rồi bấm **Dịch**. Inkport không tự gửi bản dịch khi khởi động, đăng nhập hoặc ghép.

## Nâng extension đã cài từ bản prototype

Nếu trước đây đã Load unpacked từ `dist/inkport-extension`, hãy giữ đúng thư mục tuyệt đối đó. Lệnh đóng gói làm mới thư mục sinh tự động này từ cùng allowlist với ZIP. Trong Chrome bấm **Reload** trên extension đã cài, rồi ghép lại với ứng dụng Inkport. Giữ đường dẫn cũ giúp giữ ID extension và prompt trong Chrome. Load unpacked từ một đường dẫn khác (kể cả `apps/extension`) có thể tạo ID/storage mới, khiến prompt cũ không xuất hiện; không gỡ extension cũ trước khi bảo toàn prompt.

## Giao diện trang chủ

Trang chủ hiển thị tiến độ kết nối ChatGPT và ghép extension từ trạng thái thực tế. **Mở extension** hiển thị hướng dẫn mở InkPort trên trang truyện trong Chrome. Bấm **Ghép extension / Quản lý extension** để tạo mã hoặc hủy ghép; **Đổi tài khoản** mở lại màn hình đăng nhập. Công tắc khởi động cùng máy phản ánh cài đặt hệ điều hành. Nút **−** thu nhỏ cửa sổ; **×** đóng về tray, **Thoát** mới dừng app.

## Chạy nền và phiên

Đóng cửa sổ giữ Inkport chạy nền; mở lại bằng biểu tượng Inkport trên thanh menu/tray. **Thoát Inkport** hủy công việc đang chạy và đóng cổng, giữ phiên mã hóa và khóa đã ghép. Mở lại app hoặc khởi động lại máy vẫn dùng cùng khóa; chỉ **Hủy ghép** mới thu hồi khóa. Khởi động cùng máy mặc định tắt; chỉ thay cài đặt OS khi bạn chọn ô tương ứng. Mở lần hai dùng process đang chạy.

Phiên OAuth chỉ nằm trong main process/backend trên máy và `session.enc` mã hóa bằng safeStorage async: Keychain trên macOS, DPAPI trên Windows. Không gửi token tới extension, renderer hoặc máy chủ Inkport. Cấu hình JSON gồm host/client ID và hash khóa ghép. Vị trí chuẩn là thư mục userData Electron: `~/Library/Application Support/Inkport` hoặc `%APPDATA%/Inkport`. Bộ cài không nhập/xóa credential prototype; thư mục `prototypes/chatgpt-plus/.local` cũ được giữ nguyên.

**Đăng xuất** xóa phiên cục bộ trước, hủy callback/refresh/dịch đang chạy và thử revoke tại endpoint từ discovery OpenAI đã xác minh. Nếu chưa xác nhận revoke, giao diện báo rõ; bạn có thể quản lý quyền trong ChatGPT. **Hủy ghép** vô hiệu khóa extension và hủy công việc của nó. **Quên khóa** trong Tùy chọn extension chỉ xóa khóa ở trình duyệt; prompt được giữ lại.

Nếu cổng 1455 bận, Inkport báo lỗi trong cửa sổ, không dùng hoặc đóng process lạ. Sau khi giải phóng cổng bấm **Thử lại kết nối nền**. Nếu kho khóa OS không hoạt động hoặc phiên mã hóa hỏng, Inkport dừng an toàn, không ghi plaintext. Mở khóa kho khóa rồi thử lại. Nếu file phiên hỏng không thể khôi phục, dùng **Xóa phiên lỗi trên máy** và xác nhận trong hộp thoại; thao tác không xóa prompt/khóa ghép và không xác nhận revoke từ xa. Nếu đăng xuất báo lỗi xóa file, nút Đăng xuất vẫn cho thử lại; hãy xử lý trước khi đóng app. Build macOS chưa ký có thể hỏi lại quyền Keychain khi thay bản build.

## Phát triển và kiểm chứng

Tại gốc repository: `npm ci`, `node node_modules/electron/install.js`, `npm test`, `npm start`. Backend độc lập Electron ở `packages/backend`, extension ở `apps/extension`; frontend của companion chỉ tải file cục bộ, sandbox/contextIsolation và không có Node. HTTP companion chỉ mở OAuth callback và bridge đã ghép, không mở web admin hoặc fixture.

`npm run package:mac` (mặc định arm64), `npm run package:win` (mặc định x64), `npm run package:extension`. Gói local nằm trong `dist/releases`. Lệnh đóng gói từ chối `mac --arch=x64`. `node scripts/verify-release.mjs` kiểm allowlist stage và app.asar. Build dùng Electron 45.5.0, electron-builder 26.18.0, không tự ký; lệnh local không publish. Workflow `release.yml` build Windows x64 và macOS arm64 rồi tự công bố Release khi push tag `vX.Y.Z` khớp root package.json. Xem [hướng dẫn phát hành](../../.github/RELEASING.md). Không xem là đã kiểm Windows trước khi runner Windows thực sự thành công.

Test tự động bao gồm storage, race logout/refresh/callback/write, revoke, HTTP/Origin/Host, bridge/streaming, IPC, lifecycle và hành vi extension kéo vùng/prompt. `node_modules/.bin/electron apps/desktop/tests/electron-smoke.mjs` chạy smoke Electron thật với thư mục profile tạm, không đăng nhập hoặc dịch. Lần chạy thật với tài khoản, phê duyệt OAuth và dịch do người dùng tự kiểm tra.
