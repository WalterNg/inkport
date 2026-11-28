# Phát hành InkPort

Workflow `release.yml` dùng GitHub Actions để build Windows x64 và macOS Apple Silicon arm64 rồi tự đăng GitHub Release. Người dùng tải bộ cài qua README, không cần vào Actions.

## Tạo bản phát hành

Bản `0.2.3` sửa tra cứu draft Release đã được chuẩn bị sẵn trong source: bỏ qua bước đổi phiên bản dưới đây khi phát hành bản này, chỉ chạy test, push commit rồi tạo tag `v0.2.3`.

1. Cập nhật phiên bản ứng dụng bằng `npm version 0.2.4 --no-git-tag-version` tại gốc repo (thay `0.2.4` bằng phiên bản muốn phát hành tiếp theo). Nếu thay đổi extension, cập nhật cả `apps/extension/manifest.json` và `apps/extension/package.json`, rồi chạy `npm install --package-lock-only`. Root `package.json` quyết định phiên bản bộ cài; extension có số phiên bản riêng.
2. Chạy `npm test`, commit thay đổi và push nhánh lên GitHub.
3. Tạo và push tag khớp chính xác với version trong root `package.json`:

   ```sh
   git tag v0.2.3
   git push origin v0.2.3
   ```

   Root hiện có version `0.2.3`, dùng tag `v0.2.3` sau khi đã push commit chứa thay đổi này. Với lần phát hành sau, thay tag bằng version tương ứng trong root package.json. Chạy lại tag cũ vẫn dùng mã nguồn và matrix cũ.

4. Mở **Actions → Build and release InkPort** để theo dõi. Workflow kiểm tra tag, chạy test và smoke test, build Windows x64/macOS arm64, rồi kiểm allowlist của gói.
5. Khi cả hai bản build đạt, job publish kiểm đủ ba file tải, tạo checksum SHA-256, tải chúng lên draft Release rồi công bố. Các nút README tự dùng bản có số phiên bản cao nhất mà không cần sửa link; một bản cũ build xong muộn sẽ không thay thế Latest của bản mới hơn.

Chỉ hỗ trợ tag ổn định `vX.Y.Z`, chưa hỗ trợ tag beta/rc. Bản dùng thử vẫn chưa ký số và chưa notarize; không cần cấu hình chứng thư để chạy workflow hiện tại.

## File đính kèm Release

| File | Nội dung |
| --- | --- |
| `InkPort-Windows-x64.exe` | Bộ cài Windows x64 |
| `InkPort-macOS-arm64.dmg` | Bộ cài Mac Apple Silicon |
| `InkPort-extension.zip` | Extension dùng chung |
| `SHA256SUMS.txt` | SHA-256 của ba file trên |

Runner macOS arm64 đưa extension vào artifact. Release gồm hai bộ cài, một ZIP extension và file checksum. Mac chỉ đóng gói DMG, không build ZIP ứng dụng không sử dụng. Mac Intel không còn được build hoặc đưa vào danh sách tải. Không đưa source, profile, token hoặc thư mục dữ liệu local vào Release.

## Chạy thử và xử lý lỗi

- **Run workflow** trên một nhánh chỉ build, không tạo Release. Artifact `release-mac-arm64` và `release-win-x64` lưu trong 7 ngày để người duy trì kiểm tra.
- Nếu test/build lỗi, Release không được công bố và bản tải trước đó vẫn giữ nguyên. Sửa lỗi trong commit mới rồi dùng phiên bản/tag mới.
- Nếu upload lỗi sau khi đã tạo draft, có thể chạy lại job publish để hoàn tất draft đó. Không tự ghi đè Release đã public; thay đổi mã nguồn/bộ cài cần tag mới.
- Draft có thể dùng tên nội bộ `untagged-*` trong REST API. Publisher tìm pending tag qua GraphQL, đọc draft bằng ID, hoặc dùng ID từ response tạo draft; không tìm draft bằng cách so REST `tag_name` với phiên bản. Khi công bố, publisher đặt `tag_name` chính thức.
- Nếu draft chứa file ngoài danh sách phát hành, workflow sẽ dừng để người duy trì kiểm tra và gỡ file dư. Trạng thái prerelease của draft được bỏ khi công bố vì workflow chỉ phát hành phiên bản ổn định.
- Các job publish được chạy lần lượt để bảo vệ thứ tự Latest. Hàng đợi giữ tối đa 100 job chờ khi đẩy nhiều tag; job chờ không bị bản mới tự thay thế trong giới hạn này.
- Job build chỉ có quyền đọc repo. Job publish dùng `GITHUB_TOKEN` với quyền `contents: write`, không cần PAT riêng. Chính sách tổ chức/repo phải cho phép quyền này.
- Hướng dẫn nút tải dựa trên [GitHub Releases latest download](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases).
