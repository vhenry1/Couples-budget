/** AES-256-GCM for Teller access tokens at rest. Format: v1.<iv>.<tag>.<ciphertext>, each base64. */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function keyBytes(keyB64: string): Buffer {
  const key = Buffer.from(keyB64, 'base64');
  if (key.length !== 32) throw new Error('TOKEN_ENCRYPTION_KEY must be 32 bytes (base64)');
  return key;
}

export function encryptToken(plain: string, keyB64: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyBytes(keyB64), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join('.');
}

export function decryptToken(cipherText: string, keyB64: string): string {
  const [v, iv, tag, ct] = cipherText.split('.');
  if (v !== 'v1' || !iv || !tag || !ct) throw new Error('bad_token_ciphertext');
  const decipher = createDecipheriv('aes-256-gcm', keyBytes(keyB64), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8');
}
