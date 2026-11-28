# Branding InkPort

- Ảnh gốc do người dùng cung cấp: `inkport-app-icon.png` (1254 × 1254, có alpha), thay cho tệp UUID trước đây ở gốc repository.
- Wordmark: **InkPort**, Zhi Mang Xing, xanh mực `#214B3C`; triện **墨** đỏ chu sa `#A43E35`.
- Giao diện: Be Vietnam Pro; nền trắng giấy cổ `#F8F5EC`.
- Font lưu cục bộ, kèm giấy phép SIL Open Font License. Bản Zhi Mang Xing chỉ chứa ký tự `InkPort墨` do Google Fonts cung cấp qua tham số `text`; đây là font thật, hình tham chiếu chỉ thể hiện hướng phong cách.

Chạy `npm run prepare:branding` sau khi thay ảnh nguồn, CSS hoặc font. Lệnh dùng Electron/nativeImage để đồng bộ tài nguyên vào extension và desktop, tạo PNG 16/32/48/128/256, icon macOS 1024, ICO Windows đa kích thước và icon khay hệ thống (macOS đơn sắc có @2x). Các gói kiểm tra CSS/font và mã băm nguồn/đầu ra của icon trước khi build để phát hiện tài nguyên lệch nguồn. Các tài nguyên đã sinh được lưu trong repo để có thể load extension trực tiếp.

Nguồn font chính thức:
- https://github.com/google/fonts/tree/main/ofl/zhimangxing
- https://github.com/google/fonts/tree/main/ofl/bevietnampro

Chạy `node_modules/.bin/electron scripts/check-branding.mjs` để kiểm tra font/icon bằng Chromium và xuất preview tại `dist/branding-preview`. Bộ kiểm tra không gửi dữ liệu ra mạng.
