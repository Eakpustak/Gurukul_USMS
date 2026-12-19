import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { Config } from './config/index.js';

/**
 * Secrets at rest (ADR-023): AES-256-GCM with a key from SECRETS_KEY (or, outside production,
 * derived from JWT_SECRET). Sealed form: `v1.<iv>.<tag>.<ciphertext>` (base64url). The school id
 * is bound as associated data, so a sealed value copied to another school doesn't open.
 */
export interface Secrets {
  /** False in production without SECRETS_KEY: nothing can be sealed. */
  readonly available: boolean;
  seal(plain: string, schoolId: string): string;
  open(sealed: string, schoolId: string): string;
}

export function createSecrets(config: Config): Secrets {
  const source = config.SECRETS_KEY ?? (config.isProd ? null : `dev-secrets:${config.JWT_SECRET}`);
  const key = source ? createHash('sha256').update(source).digest() : null;
  const need = () => {
    if (!key) throw new Error('SECRETS_KEY is not set');
    return key;
  };
  return {
    available: key !== null,
    seal(plain, schoolId) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', need(), iv);
      c.setAAD(Buffer.from(schoolId));
      const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
      return ['v1', iv, c.getAuthTag(), body]
        .map((x) => (typeof x === 'string' ? x : x.toString('base64url')))
        .join('.');
    },
    open(sealed, schoolId) {
      const [v, iv, tag, body] = sealed.split('.');
      if (v !== 'v1' || !iv || !tag || body === undefined) throw new Error('not a sealed secret');
      const d = createDecipheriv('aes-256-gcm', need(), Buffer.from(iv, 'base64url'), {
        authTagLength: 16, // a shortened tag would be easier to forge
      });
      d.setAAD(Buffer.from(schoolId));
      d.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8');
    },
  };
}
