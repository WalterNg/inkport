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
- **Tag chưa có cả local lẫn remote, master và version đã sẵn sàng:** đưa đúng 3 lệnh trong một khối `bash` (điền đúng tag từ version root):
  ```bash
  git push origin master
  git tag vX.Y.Z
  git push origin vX.Y.Z
  ```
- **Tag local đã ở HEAD, remote chưa có:** bỏ dòng `git tag`; chỉ đưa `git push origin master` và `git push origin <tag>`.
- **Tag remote đã trỏ đúng HEAD:** không nhắc tạo/push lại tag; báo ngắn rằng tag đã ở HEAD trên remote.
- **Tag đã trỏ một commit khác, hoặc tag local và remote bất đồng:** không dùng force, không xóa hoặc tái sử dụng tag. Mặc định phiên bản kế tiếp tăng +1 patch (`X.Y.(Z+1)` cho root `package.json` và cho `apps/extension` nếu extension có thay đổi). Nếu người dùng chỉ hỏi nhắc lệnh thì báo ngắn rằng version này đã được dùng và gợi ý nâng lên bản +1 patch rồi commit trước khi tạo tag; nếu người dùng yêu cầu chuẩn bị release thì tự nâng lên +1 patch, chạy test và commit trước khi xuất lệnh release. Chỉ đưa `git push origin master` nếu `master` có commit mới cần đẩy.

## Định dạng bàn giao

Giữ câu trả lời **ngắn gọn tối đa** — không viết nhiều mục tiêu đề, không giải thích dài về workflow hay nút tải README trừ khi người dùng hỏi.

Khi đã sẵn sàng phát hành, trả về đúng dạng:

````markdown
Để phát hành:

```bash
git push origin master
git tag v0.2.5
git push origin v0.2.5
```
````

(Luôn điền đúng version thực tế từ root `package.json`, không để placeholder, không hardcode số phiên bản mẫu và không dùng `git push --tags`.)

Khi bị chặn bởi một điều kiện ở mục trên (chưa commit, sai nhánh, tag đã dùng, hoặc chưa kiểm tra được remote), chỉ ghi **1–2 dòng ngắn** nêu đúng lý do và khối `bash` gồm những lệnh có thể chạy ngay (nếu có).

Nếu công việc vừa hoàn tất chỉ sửa tài liệu hoặc skill, không yêu cầu tạo phiên bản ứng dụng mới chỉ để lưu thay đổi đó.
