# Inkport

Ứng dụng dịch chương truyện theo yêu cầu với ChatGPT của riêng bạn.

Hướng dẫn cài Windows/macOS, ghép extension và phát triển: [Ứng dụng Inkport](apps/desktop/README.md).

- `apps/desktop`: ứng dụng Electron, cửa sổ thiết lập tiếng Việt và tray.
- `apps/extension`: extension Chrome MV3, giữ prompt và vùng kéo đã kiểm chứng.
- `packages/backend`: OAuth, phiên, dịch streaming và bridge loopback độc lập Electron.

Chạy kiểm tra tại gốc bằng `npm ci` và `npm test`. Bộ cài đang ở trạng thái chưa ký; không có tự cập nhật binary.
