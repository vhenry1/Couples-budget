import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createVerifier } from '../../functions/bank/auth';

const AUTH = 'https://ep-test.neonauth.us-east-2.aws.neon.tech/neondb/auth';

async function setup() {
  const { publicKey, privateKey } = await generateKeyPair('EdDSA', { crv: 'Ed25519' });
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'EdDSA' };
  const verify = createVerifier('https://unused.example/jwks', AUTH, createLocalJWKSet({ keys: [jwk] }));
  const sign = (o: { iss?: string; exp?: string | number; sub?: string } = {}, key = privateKey) =>
    new SignJWT({}).setProtectedHeader({ alg: 'EdDSA', kid: 'k1' }).setSubject(o.sub ?? 'user-a')
      .setIssuer(o.iss ?? new URL(AUTH).origin).setIssuedAt().setExpirationTime(o.exp ?? '15m').sign(key);
  return { verify, sign };
}

describe('createVerifier', () => {
  it('accepts a valid Neon Auth token', async () => {
    const { verify, sign } = await setup();
    expect(await verify(`Bearer ${await sign()}`)).toEqual({ userId: 'user-a' });
  });
  it('rejects a missing or non-bearer header', async () => {
    const { verify } = await setup();
    expect(await verify(null)).toBeNull();
    expect(await verify('Basic abc')).toBeNull();
  });
  it('rejects the wrong issuer, an expired token, or a different signing key', async () => {
    const { verify, sign } = await setup();
    expect(await verify(`Bearer ${await sign({ iss: 'https://evil.example' })}`)).toBeNull();
    expect(await verify(`Bearer ${await sign({ exp: Math.floor(Date.now() / 1000) - 60 })}`)).toBeNull();
    const other = await generateKeyPair('EdDSA', { crv: 'Ed25519' });
    expect(await verify(`Bearer ${await sign({}, other.privateKey)}`)).toBeNull();
  });
});
