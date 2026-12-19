import { jwtVerify, SignJWT } from 'jose';

const ISSUER = 'usms-api';
const AUDIENCE = 'usms-web';
/** Own audience: half a sign-in is never an access token. */
const AUD_TWO_STEP = 'usms-two-step';

/** The first step went through: who, at which school, and how (password, Google). */
export interface TwoStepClaims {
  sub: string;
  sch: string;
  method: string | null;
}

export interface AccessClaims {
  sub: string;
  sid: string;
  /** School the session belongs to (ADR-020). */
  sch: string;
}

export function createJwt(secret: string, ttlSec: number) {
  const key = new TextEncoder().encode(secret);
  return {
    ttlSec,
    async sign(claims: AccessClaims): Promise<string> {
      return new SignJWT({ sid: claims.sid, sch: claims.sch })
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject(claims.sub)
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime(`${ttlSec}s`)
        .sign(key);
    },
    async signChallenge(c: TwoStepClaims): Promise<string> {
      return new SignJWT({ sch: c.sch, method: c.method })
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject(c.sub)
        .setIssuer(ISSUER)
        .setAudience(AUD_TWO_STEP)
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(key);
    },
    async verifyChallenge(token: string): Promise<TwoStepClaims | null> {
      try {
        const { payload } = await jwtVerify(token, key, {
          issuer: ISSUER,
          audience: AUD_TWO_STEP,
          algorithms: ['HS256'],
        });
        if (typeof payload.sub !== 'string' || typeof payload.sch !== 'string') return null;
        return {
          sub: payload.sub,
          sch: payload.sch,
          method: typeof payload.method === 'string' ? payload.method : null,
        };
      } catch {
        return null;
      }
    },
    async verify(token: string): Promise<AccessClaims | null> {
      try {
        const { payload } = await jwtVerify(token, key, {
          issuer: ISSUER,
          audience: AUDIENCE,
          algorithms: ['HS256'],
        });
        if (
          typeof payload.sub !== 'string' ||
          typeof payload.sid !== 'string' ||
          typeof payload.sch !== 'string'
        )
          return null;
        return { sub: payload.sub, sid: payload.sid, sch: payload.sch };
      } catch {
        return null;
      }
    },
  };
}
export type Jwt = ReturnType<typeof createJwt>;
