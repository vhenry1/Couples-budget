/** Verifies the caller's Neon Auth JWT (Managed Better Auth: EdDSA, issuer = Auth URL origin). */
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export function createVerifier(jwksUrl: string, authBaseUrl: string, jwks: JWTVerifyGetKey = createRemoteJWKSet(new URL(jwksUrl))) {
  const issuer = new URL(authBaseUrl).origin;
  return async (authHeader: string | null): Promise<{ userId: string } | null> => {
    if (!authHeader?.toLowerCase().startsWith('bearer ')) return null;
    try {
      const { payload } = await jwtVerify(authHeader.slice(7).trim(), jwks, { issuer });
      return typeof payload.sub === 'string' && payload.sub ? { userId: payload.sub } : null;
    } catch {
      return null;
    }
  };
}
