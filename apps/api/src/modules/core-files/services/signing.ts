import { createHmac, timingSafeEqual } from 'node:crypto';

/** Signed download links: work in <img src>, expire quickly (SECURITY.md: TTL ≤ 5 min). */
export const LINK_TTL_SEC = 300;

export function createSigner(secret: string) {
  // A separate key from the JWT one, derived so tokens and links can't be swapped.
  const key = createHmac('sha256', secret).update('usms/files/v1').digest();
  const mac = (id: string, exp: number, dl: boolean) =>
    createHmac('sha256', key)
      .update(`${id}.${exp}.${dl ? 1 : 0}`)
      .digest('base64url');
  return {
    url(id: string, opts: { download?: boolean; now?: number } = {}) {
      const exp = Math.floor((opts.now ?? Date.now()) / 1000) + LINK_TTL_SEC;
      const dl = Boolean(opts.download);
      return `/api/v1/files/${id}?exp=${exp}&sig=${mac(id, exp, dl)}${dl ? '&dl=1' : ''}`;
    },
    verify(id: string, exp: number, sig: string, dl: boolean, now = Date.now()) {
      if (!Number.isFinite(exp) || exp < now / 1000) return false;
      const want = Buffer.from(mac(id, exp, dl));
      const got = Buffer.from(sig);
      return want.length === got.length && timingSafeEqual(want, got);
    },
  };
}
