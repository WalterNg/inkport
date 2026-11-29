---
name: inkport-release-packaging
description: Đóng gói InkPort cục bộ và luôn gom toàn bộ file build vào thư mục phiên bản mới dist/releases/vX.Y.Z/. Dùng mỗi khi đóng gói ứng dụng desktop (mac/win) hoặc extension cho một phiên bản InkPort.
metadata:
  short-description: Đóng gói và gom vào folder dist/releases/vX.Y.Z
---

# Đóng gói theo thư mục phiên bản InkPort

Mỗi khi đóng gói InkPort cục bộ (`npm run package:mac`, `npm run package:win`, hoặc `npm run package:extension`):

1. Đọc phiên bản root `X.Y.Z` từ `package.json` ở gốc repo (và phiên bản extension từ `apps/extension/manifest.json`). Không tự tạo tên thư mục từ phiên bản extension.
2. Chạy lệnh đóng gói phù hợp (`npm run package:mac`, `npm run package:win`, hoặc `npm run package:extension`).
3. **Luôn tạo thư mục phiên bản `dist/releases/v<X.Y.Z>/`** (tạo mới nếu chưa tồn tại; không xóa hay sửa các thư mục `dist/releases/v*/` của phiên bản trước).
4. **Di chuyển toàn bộ sản phẩm vừa build ở gốc `dist/releases/` vào `dist/releases/v<X.Y.Z>/`** để thư mục `dist/releases/` luôn gọn gàng:
   - Bộ cài và blockmap khớp phiên bản: `InkPort-<X.Y.Z>-*` (`.dmg`, `.exe`, `.blockmap`).
   - File ZIP extension vừa build: `InkPort-extension-<extVersion>.zip`.
   - Thư mục unpacked và metadata build mới sinh: `mac-arm64/`, `win-unpacked/`, `builder-debug.yml`, `builder-effective-config.yaml`, `latest-mac.yml`, `latest.yml`.
   - Nếu thư mục đích `dist/releases/v<X.Y.Z>/mac-arm64` (hoặc `win-unpacked`) đã tồn tại từ lần rebuild cùng phiên bản, thay thế bản cũ bên trong `v<X.Y.Z>/` bằng bản mới nhất.
5. **Giữ nguyên không đụng tới:**
   - `dist/releases/_build-cache/` và các thư mục `dist/releases/v*/` cũ khác.
   - `dist/inkport-extension/` và `dist/inkport-extension.zip` ở gốc `dist/` (để Chrome dùng cho Load unpacked / Reload).
6. Giữ nguyên đường dẫn mặc định của `scripts/package-release.mjs` và `apps/desktop/build/electron-builder.cjs` để không ảnh hưởng CI (`release.yml` và `scripts/release-assets.mjs`).
7. Xác nhận danh sách file trong `dist/releases/v<X.Y.Z>/` và báo đường dẫn cụ thể cho người dùng.
