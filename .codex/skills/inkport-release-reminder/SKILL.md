---
name: inkport-release-reminder
description: Nhắc push master và tạo/push tag phát hành đúng phiên bản cho InkPort. Dùng khi người dùng hỏi lệnh push/tag hoặc khi bàn giao thay đổi app, extension hay đóng gói cần phát hành; không áp dụng cho câu hỏi khái niệm Git hoặc tự yêu cầu release khi chỉ sửa tài liệu/skill.
---

# Nhắc phát hành InkPort

Mặc định chỉ kiểm tra và nhắc bằng tiếng Việt. Lời nhắc không tự cấp quyền nâng version, commit, push hoặc tạo tag; chỉ thực hiện các việc đó khi người dùng đã yêu cầu. Không tự chuyển nhánh hoặc di chuyển tag cũ.

## Kiểm tra trước khi nhắc

- Xác định gốc repo bằng `git rev-parse --show-toplevel`, đọc `AGENTS.md` và version hiện tại từ root `package.json`. Skill dành cho dự án InkPort (`name: inkport`); không dùng version workspace desktop/extension thay cho version root.
- Đọc trạng thái với `git status --short`, `git branch --show-current`, `git rev-parse HEAD` và `git remote get-url origin`. Nhánh phát hành của dự án là `master`.
- Tag mong đợi là chữ `v` cộng version root, dạng ổn định `vX.Y.Z`. Đọc `.github/RELEASING.md` hoặc `.github/workflows/release.yml` khi cần đối chiếu quy trình; không lấy số version mẫu trong tài liệu làm số hiện tại.
- Kiểm tra tag local bằng Git và so commit đích với HEAD. Với annotated tag, dùng revision `refs/tags/<tag>^{commit}` để so commit, không so object của tag.
- Khi mạng cho phép, dùng `git ls-remote origin` với các ref cụ thể: `refs/heads/master`, `refs/tags/<tag>` và `refs/tags/<tag>^{}`. Ưu tiên ref peeled `^{}` cho annotated tag. Nếu không đọc được remote, nói rõ chưa xác minh; không kết luận tag remote chưa tồn tại. Không dùng fetch/push để thay thế một phép kiểm tra chỉ đọc.

## Chọn lời nhắc theo trạng thái

- **Còn thay đổi chưa commit:** nhắc hoàn tất kiểm tra và commit phần cần phát hành trước. Không coi HEAD hiện tại là phiên bản đã chứa những thay đổi đó, không đưa lệnh gắn tag như thể đã sẵn sàng.
- **Đang ở nhánh khác master hoặc detached HEAD:** nêu nhánh hiện tại và nhắc đưa commit cần phát hành vào master trước; không tự checkout/merge và không hướng dẫn push một master chưa chứa thay đổi.
- **Master chưa đồng bộ hoặc remote chưa xác minh:** nêu phần chưa biết/cần đồng bộ. Lệnh push thông thường không dùng force; không khẳng định sẽ thành công nếu chưa xác minh lịch sử remote.
- **Tag chưa có cả local lẫn remote, master và version đã sẵn sàng:** đưa ba lệnh cụ thể theo thứ tự: push `master` lên `origin`, tạo annotated tag theo version root với thông điệp `InkPort <tag>`, rồi push đúng tag đó lên `origin`.
- **Tag local đã ở HEAD, remote chưa có:** bỏ bước tạo lại tag; chỉ nhắc push master và push tag hiện có.
- **Tag remote đã trỏ đúng HEAD:** không nhắc tạo/push lại tag. Nếu người dùng chờ file tải, hướng tới lần chạy Actions/Release của tag đó thay vì khẳng định bộ cài đã được công bố.
- **Tag đã trỏ một commit khác, hoặc tag local và remote bất đồng:** không dùng force, không xóa hoặc tái sử dụng tag. Nêu rằng version này đã được dùng; cần chọn version mới, cập nhật root `package.json`/`package-lock.json` và commit trước khi tạo tag mới. Có thể nhắc push master riêng nếu phù hợp, nhưng không tự nâng version hay trình bày một version đề xuất như đã được chốt.

## Bàn giao ngắn gọn

Kết thúc bằng lời nhắc và khối lệnh chỉ gồm những bước còn cần làm. Điền version/tag cụ thể đã kiểm tra, không để placeholder, không hardcode số phiên bản từ lần trước và không dùng `git push --tags`.

Nói rõ push master chỉ đưa code lên GitHub; push tag mới kích hoạt workflow build Windows/Mac Apple Silicon rồi công bố hai ZIP đã kèm extension. Nút tải README hoạt động khi Release tương ứng đã được công bố thành công. Chạy lại workflow của tag cũ vẫn dùng code của tag cũ, không tự lấy bản sửa mới trên master.

Nếu công việc vừa hoàn tất chỉ sửa tài liệu hoặc skill, không yêu cầu tạo phiên bản ứng dụng mới chỉ để lưu thay đổi đó.
