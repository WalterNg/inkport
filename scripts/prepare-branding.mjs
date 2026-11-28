// Chạy bằng Electron để tạo icon PNG/ICO chất lượng cao trên cả Windows và macOS.
import { nativeImage } from 'electron';
import { mkdir, readFile, writeFile, copyFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const master = nativeImage.createFromPath(join(root, 'assets/branding/inkport-app-icon.png'));
if (master.isEmpty()) throw Error('Không đọc được ảnh icon InkPort.');
const png = size => master.resize({ width: size, height: size, quality: 'best' }).toPNG();
for (const directory of ['apps/extension/assets/fonts', 'apps/extension/assets/icons', 'apps/desktop/assets/fonts']) await mkdir(join(root, directory), { recursive: true });
for (const file of await readdir(join(root, 'assets/branding/fonts'))) {
  for (const target of ['apps/extension/assets/fonts', 'apps/desktop/assets/fonts']) await copyFile(join(root, 'assets/branding/fonts', file), join(root, target, file));
}
for (const target of ['apps/extension/assets', 'apps/desktop/assets']) await copyFile(join(root, 'assets/branding/brand.css'), join(root, target, 'brand.css'));
for (const size of [16, 32, 48, 128, 256]) await writeFile(join(root, `apps/extension/assets/icons/icon-${size}.png`), png(size));
await writeFile(join(root, 'apps/desktop/assets/icon-macos.png'), png(1024));
// Icon khay macOS là mặt nạ đơn sắc của nét I, không mang nền giấy/triện.
// Chỉ chuyển đổi tài nguyên sang định dạng template của hệ điều hành.
const bitmap = master.toBitmap(), originalSize = master.getSize(), side = 850;
const mask = Buffer.alloc(side * side * 4);
for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
  const sx = x + 200, sy = y + 180;
  if (sx >= originalSize.width || sy >= originalSize.height) continue;
  const from = (sy * originalSize.width + sx) * 4, to = (y * side + x) * 4;
  const blue = bitmap[from], green = bitmap[from + 1], red = bitmap[from + 2];
  if (bitmap[from + 3] && red < 80 && green < 130 && blue < 100 && green > red && sx > 330 && sx < 950) mask[to + 3] = bitmap[from + 3];
}
const template = nativeImage.createFromBitmap(mask, { width: side, height: side });
await writeFile(join(root, 'apps/desktop/assets/trayTemplate.png'), template.resize({ width: 20, height: 20, quality: 'best' }).toPNG());
await writeFile(join(root, 'apps/desktop/assets/trayTemplate@2x.png'), template.resize({ width: 40, height: 40, quality: 'best' }).toPNG());
await writeFile(join(root, 'apps/desktop/assets/tray-windows.png'), png(32));
// ICO hỗ trợ ảnh PNG nhúng; giữ đủ kích thước để Windows chọn đúng theo DPI.
const sizes = [16, 24, 32, 48, 64, 128, 256], images = sizes.map(png);
const header = Buffer.alloc(6 + sizes.length * 16); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
for (let i = 0; i < sizes.length; i++) {
  const entry = 6 + i * 16; header[entry] = header[entry + 1] = sizes[i] === 256 ? 0 : sizes[i];
  header.writeUInt16LE(1, entry + 4); header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(images[i].length, entry + 8); header.writeUInt32LE(offset, entry + 12); offset += images[i].length;
}
await writeFile(join(root, 'apps/desktop/assets/icon-windows.ico'), Buffer.concat([header, ...images]));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const generated = { source: hash(await readFile(join(root, 'assets/branding/inkport-app-icon.png'))), files: {} };
for (const file of ['apps/desktop/assets/icon-macos.png', 'apps/desktop/assets/icon-windows.ico', 'apps/desktop/assets/trayTemplate.png', 'apps/desktop/assets/trayTemplate@2x.png', 'apps/desktop/assets/tray-windows.png', ...[16,32,48,128,256].map(size => `apps/extension/assets/icons/icon-${size}.png`)]) generated.files[file] = hash(await readFile(join(root,file)));
await writeFile(join(root, 'assets/branding/generated-icons.json'), JSON.stringify(generated,null,2)+'\n');
console.log('Đã đồng bộ font và icon InkPort cho extension/desktop.');
process.exit(0);
