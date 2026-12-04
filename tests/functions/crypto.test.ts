import { randomBytes } from 'node:crypto';
import { decryptToken, encryptToken } from '../../functions/bank/crypto';

const key = randomBytes(32).toString('base64');

describe('token encryption', () => {
  it('round-trips a token without storing it in the clear', () => {
    const c = encryptToken('token_abc123', key);
    expect(c).toMatch(/^v1\.[^.]+\.[^.]+\.[^.]+$/);
    expect(c).not.toContain('token_abc123');
    expect(decryptToken(c, key)).toBe('token_abc123');
    expect(encryptToken('token_abc123', key)).not.toBe(c); // fresh IV each time
  });
  it('fails on a wrong key', () => {
    expect(() => decryptToken(encryptToken('t', key), randomBytes(32).toString('base64'))).toThrow();
  });
  it('fails on a tampered ciphertext', () => {
    const [v, iv, tag, ct] = encryptToken('token_abc123', key).split('.');
    const flipped = Buffer.from(ct, 'base64'); flipped[0] ^= 1;
    expect(() => decryptToken([v, iv, tag, flipped.toString('base64')].join('.'), key)).toThrow();
  });
  it('rejects a key that is not 32 bytes', () => {
    expect(() => encryptToken('t', randomBytes(16).toString('base64'))).toThrow(/32 bytes/);
  });
});
