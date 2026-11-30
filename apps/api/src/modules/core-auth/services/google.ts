import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

/**
 * Google Identity Services ID tokens (the "Sign in with Google" button). Checked here with
 * Google's published keys: signature, issuer, audience = our client ID, expiry. Only a verified
 * email counts. No Google tokens are stored; we only read the email to find the school login.
 */
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

/** Google's signing keys; tests swap in a local key set (`googleKeys.get = createLocalJWKSet(…)`). */
export const googleKeys: { get: JWTVerifyGetKey } = {
  get: createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')),
};

export interface GoogleIdentity {
  email: string;
  sub: string;
}

/** The verified email inside the token, or null when the token isn't good for us. */
export async function verifyGoogleCredential(
  credential: string,
  clientId: string,
): Promise<GoogleIdentity | null> {
  try {
    const { payload } = await jwtVerify(credential, googleKeys.get, {
      issuer: ISSUERS,
      audience: clientId,
      algorithms: ['RS256'],
      clockTolerance: 30,
    });
    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
    if (!email || payload.email_verified !== true || !payload.sub) return null;
    return { email, sub: payload.sub };
  } catch {
    return null;
  }
}
