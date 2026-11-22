import { hash, verify } from '@node-rs/argon2';

// argon2id, OWASP 2024 baseline: m=19 MiB, t=2, p=1 (SECURITY.md §2).
const OPTS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(plain: string): Promise<string> {
  return hash(plain, OPTS);
}

export async function verifyPassword(stored: string, plain: string): Promise<boolean> {
  try {
    return await verify(stored, plain);
  } catch {
    return false;
  }
}

/** Used when the account doesn't exist so response time doesn't reveal that. */
let dummyHash: Promise<string> | null = null;
export async function burnVerify(plain: string): Promise<void> {
  dummyHash ??= hashPassword('not-a-real-password-for-timing');
  await verifyPassword(await dummyHash, plain);
}
