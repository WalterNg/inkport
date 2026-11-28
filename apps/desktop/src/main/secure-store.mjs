import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export const storageMessage = 'Không mở được kho khóa bảo vệ của hệ điều hành. Phiên không được lưu dạng văn bản. Hãy mở khóa kho khóa rồi thử lại.';
export class SecureStore {
  constructor(directory, safeStorage) { this.directory = directory; this.crypto = safeStorage; this.path = join(directory, 'session.enc'); this.queue = Promise.resolve(); }
  serialize(job) { const result = this.queue.catch(() => {}).then(job); this.queue = result; return result; }
  async available() {
    if (!await this.crypto.isAsyncEncryptionAvailable() || this.crypto.getSelectedStorageBackend?.() === 'basic_text') throw Error(storageMessage);
  }
  read() { return this.serialize(async () => {
    try {
      await this.available();
      let encrypted;
      try { encrypted = await readFile(this.path); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
      const decoded = await this.crypto.decryptStringAsync(encrypted);
      const profile = JSON.parse(decoded.result);
      if (!profile || typeof profile !== 'object' || Array.isArray(profile) || typeof profile.access_token !== 'string' || !Array.isArray(profile.scopes)) throw Error();
      if (decoded.shouldReEncrypt) await this.write(profile);
      return profile;
    } catch { throw Error(storageMessage); }
  }); }
  async write(profile) {
    let temporary;
    try {
      await this.available();
      const encrypted = await this.crypto.encryptStringAsync(JSON.stringify(profile));
      if (!Buffer.isBuffer(encrypted) || !encrypted.length) throw Error();
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      temporary = `${this.path}.${randomUUID()}.tmp`;
      await writeFile(temporary, encrypted, { mode: 0o600, flag: 'wx' });
      await rename(temporary, this.path);
    } catch { throw Error(storageMessage); }
    finally { if (temporary) await rm(temporary, { force: true }).catch(() => {}); }
  }
  save(profile) { return this.serialize(() => this.write(profile)); }
  remove() { return this.serialize(async () => { try { await rm(this.path, { force: true }); } catch { throw Error('Không xóa được phiên trên đĩa. Hãy kiểm tra quyền thư mục dữ liệu Inkport.'); } }); }
}
