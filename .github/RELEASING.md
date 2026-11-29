# Phát hành InkPort

Workflow `release.yml` dùng GitHub Actions để build Windows x64 và macOS Apple Silicon arm64 rồi tự đăng GitHub Release. Người dùng tải bộ cài qua README, không cần vào Actions.

## Tạo bản phát hành

Bản `0.2.4` gộp bộ cài và extension theo hệ điều hành đã được chuẩn bị sẵn trong source: bỏ qua bước đổi phiên bản dưới đây khi phát hành bản này, chỉ chạy test, push commit rồi tạo tag `v0.2.4`.

1. Cập nhật phiên bản ứng dụng bằng `npm version 0.2.5 --no-git-tag-version` tại gốc repo (thay `0.2.5` bằng phiên bản muốn phát hành tiếp theo). Nếu thay đổi extension, cập nhật cả `apps/extension/manifest.json` và `apps/extension/package.json`, rồi chạy `npm install --package-lock-only`. Root `package.json` quyết định phiên bản bộ cài; extension có số phiên bản riêng.
2. Chạy `npm test`, commit thay đổi và push nhánh lên GitHub.
3. Tạo và push tag khớp chính xác với version trong root `package.json`:

   ```sh
   git tag v0.2.4
   git push origin v0.2.4
   ```

   Root hiện có version `0.2.4`, dùng tag `v0.2.4` sau khi đã push commit chứa thay đổi này. Với lần phát hành sau, thay tag bằng version tương ứng trong root package.json. Chạy lại tag cũ vẫn dùng mã nguồn và cách đóng gói cũ.

4. Mở **Actions → Build and release InkPort** để theo dõi. Workflow kiểm tra tag, chạy test và smoke test, build Windows x64/macOS arm64, kiểm allowlist app rồi tạo ZIP bộ cài kèm extension. Từng file bên trong ZIP được kiểm SHA-256 với source, chặn file thiếu, dư, trùng hoặc sai byte trước khi upload artifact.
5. Khi cả hai bản build đạt, job publish kiểm đủ hai ZIP, tạo checksum SHA-256, tải chúng lên draft Release rồi công bố. Các nút README tự dùng bản có số phiên bản cao nhất mà không cần sửa link; một bản cũ build xong muộn sẽ không thay thế Latest của bản mới hơn.

Chỉ hỗ trợ tag ổn định `vX.Y.Z`, chưa hỗ trợ tag beta/rc. Bản dùng thử vẫn chưa ký số và chưa notarize; không cần cấu hình chứng thư để chạy workflow hiện tại.

## File đính kèm Release

| File | Nội dung |
| --- | --- |
| `InkPort-Windows-x64.zip` | Bộ cài Windows x64 + thư mục extension + hướng dẫn |
| `InkPort-macOS-arm64.zip` | Bộ cài Mac Apple Silicon + thư mục extension + hướng dẫn |
| `SHA256SUMS.txt` | SHA-256 của hai ZIP trên |

Mỗi runner tạo đúng một ZIP. Bên trong gồm `InkPort-Windows-x64.exe` hoặc `InkPort-macOS-arm64.dmg`, thư mục `chrome-extension/` chứa toàn bộ file extension trong allowlist, và `HUONG-DAN.txt`. Extension đã giải nén sẵn, không lồng thêm ZIP extension. Payload EXE/DMG được lưu trong ZIP không nén lại để giảm CPU; tài nguyên extension và hướng dẫn được nén. Không đưa profile, token hoặc dữ liệu local vào gói tải. Mac Intel không được hỗ trợ.

Lệnh chuẩn bị ZIP là `node scripts/release-assets.mjs prepare mac arm64` hoặc `prepare win x64`, chạy sau bước package và verify-release. Thư viện ZIP chỉ được nạp trong bước prepare trên runner đã cài dependency; bước kiểm tag và job publish vẫn không cần cài Electron/dependency.

## Chạy thử và xử lý lỗi

- **Run workflow** trên một nhánh chỉ build, không tạo Release. Artifact `release-mac-arm64` và `release-win-x64` lưu trong 7 ngày để người duy trì kiểm tra.
- Nếu test/build lỗi, Release không được công bố và bản tải trước đó vẫn giữ nguyên. Sửa lỗi trong commit mới rồi dùng phiên bản/tag mới.
- Nếu upload lỗi sau khi đã tạo draft, có thể chạy lại job publish để hoàn tất draft đó. Không tự ghi đè Release đã public; thay đổi mã nguồn/bộ cài cần tag mới.
- Draft có thể dùng tên nội bộ `untagged-*` trong REST API. Publisher tìm pending tag qua GraphQL, đọc draft bằng ID, hoặc dùng ID từ response tạo draft; không tìm draft bằng cách so REST `tag_name` với phiên bản. Khi công bố, publisher đặt `tag_name` chính thức.
- Nếu draft chứa file ngoài danh sách phát hành, workflow sẽ dừng để người duy trì kiểm tra và gỡ file dư. Trạng thái prerelease của draft được bỏ khi công bố vì workflow chỉ phát hành phiên bản ổn định.
- Các job publish được chạy lần lượt để bảo vệ thứ tự Latest. Hàng đợi giữ tối đa 100 job chờ khi đẩy nhiều tag; job chờ không bị bản mới tự thay thế trong giới hạn này.
- Job build chỉ có quyền đọc repo. Job publish dùng `GITHUB_TOKEN` với quyền `contents: write`, không cần PAT riêng. Chính sách tổ chức/repo phải cho phép quyền này.
- Hướng dẫn nút tải dựa trên [GitHub Releases latest download](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases).
