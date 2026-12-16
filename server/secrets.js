// Encryption at rest for what must not lie readable in the data folder (the signature).
// The key is a random file beside the database, never in the database, the change log or a response.
// shortcut: one key per data folder, protected by file mode only; the abgleich module must hand it to a paired device, the desktop app may move it to the keychain.
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function createSecrets(dataDir) {
  const file = path.join(dataDir, 'secret.key');
  try {
    writeFileSync(file, randomBytes(32), { mode: 0o600, flag: 'wx' });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  const key = readFileSync(file);
  return {
    /** @param {Buffer} bytes @returns {Buffer} iv + ciphertext + tag */
    seal(bytes) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      return Buffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
    },
    /** @param {Buffer} sealed */
    open(sealed) {
      const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12), { authTagLength: 16 });
      decipher.setAuthTag(sealed.subarray(-16));
      return Buffer.concat([decipher.update(sealed.subarray(12, -16)), decipher.final()]);
    },
  };
}
