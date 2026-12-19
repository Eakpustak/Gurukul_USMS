import type { GatewayProvider, OnlineCheckout } from '@usms/shared';

/*
 * The gateways' browser checkouts, the parts we use (fees slices 11 and 18; also the public
 * admission form's form fee, admissions slice 7). `studentId` below is any scope id the page
 * resumes by (a student, or an admission form waiting for its fee).
 * - Razorpay Standard Checkout: a modal that hands back a signed payment id.
 * - Cashfree JS SDK v3: `checkout({ paymentSessionId, redirectTarget: '_modal' })`.
 * - PhonePe PG Standard Checkout: `PhonePeCheckout.transact({ tokenUrl, type: 'IFRAME' })`.
 * Cashfree and PhonePe hand back nothing to verify: the server asks the gateway afterwards.
 * If a script won't load, Cashfree / PhonePe fall back to a full-page redirect to the pay page;
 * the parent comes back to /family?paid=… and the card resumes the check.
 */

export interface RzpSuccess {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}
interface RzpInstance {
  open(): void;
  on(event: 'payment.failed', cb: (r: { error?: { description?: string } }) => void): void;
}
interface CashfreeResult {
  error?: { message?: string };
  redirect?: boolean;
  paymentDetails?: { paymentMessage?: string };
}
interface CashfreeInstance {
  checkout(o: {
    paymentSessionId: string;
    redirectTarget: '_modal' | '_self';
  }): Promise<CashfreeResult>;
}
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RzpInstance;
    Cashfree?: (o: { mode: 'sandbox' | 'production' }) => CashfreeInstance;
    PhonePeCheckout?: {
      transact(o: {
        tokenUrl: string;
        callback: (r: string) => void;
        type: 'IFRAME' | 'REDIRECT';
      }): void;
      closePage?(): void;
    };
  }
}

const SCRIPTS: Record<GatewayProvider, { src: string; ready: () => boolean }> = {
  razorpay: { src: 'https://checkout.razorpay.com/v1/checkout.js', ready: () => !!window.Razorpay },
  cashfree: { src: 'https://sdk.cashfree.com/js/v3/cashfree.js', ready: () => !!window.Cashfree },
  phonepe: {
    src: 'https://mercury.phonepe.com/web/bundle/checkout.js',
    ready: () => !!window.PhonePeCheckout,
  },
};
const loading = new Map<GatewayProvider, Promise<void>>();

/** Loads a gateway's checkout script once. */
export function loadCheckout(provider: GatewayProvider): Promise<void> {
  const s = SCRIPTS[provider];
  if (s.ready()) return Promise.resolve();
  let p = loading.get(provider);
  if (!p) {
    p = new Promise<void>((resolve, reject) => {
      const el = document.createElement('script');
      el.src = s.src;
      el.async = true;
      el.onload = () => (s.ready() ? resolve() : reject(new Error('no checkout')));
      el.onerror = () => {
        loading.delete(provider);
        el.remove();
        reject(new Error('checkout failed to load'));
      };
      document.head.appendChild(el);
    });
    loading.set(provider, p);
  }
  return p;
}

/** A payment we left the page for (redirect checkout), to check when the parent comes back. */
const PENDING_KEY = 'usms.fees.online';
export interface PendingOnline {
  studentId: string;
  orderId: string;
}
export const pendingOnline = {
  save: (p: PendingOnline) => sessionStorage.setItem(PENDING_KEY, JSON.stringify(p)),
  take(studentId: string): PendingOnline | null {
    try {
      const p = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null') as PendingOnline | null;
      if (!p || p.studentId !== studentId) return null;
      sessionStorage.removeItem(PENDING_KEY);
      return p;
    } catch {
      return null;
    }
  },
};

export interface CheckoutHandlers {
  /** Razorpay: the signed result to verify. */
  onSigned: (r: RzpSuccess) => void;
  /** Cashfree / PhonePe: the parent finished in the checkout; ask the server. */
  onConcluded: () => void;
  /** Closed without paying: back to choosing (same attempt, same order). */
  onDismiss: () => void;
}

/** Opens the school's gateway checkout for an order the server made. */
export async function openCheckout(
  provider: GatewayProvider,
  studentId: string,
  c: Pick<OnlineCheckout, 'orderId' | 'checkout'>,
  h: CheckoutHandlers,
): Promise<void> {
  const redirect = () => {
    pendingOnline.save({ studentId, orderId: c.orderId });
    window.location.assign(c.checkout.token!);
  };

  if (provider === 'razorpay') {
    await loadCheckout('razorpay');
    const accent = getComputedStyle(document.documentElement)
      .getPropertyValue('--color-accent')
      .trim();
    const rzp = new window.Razorpay!({
      key: c.checkout.keyId,
      order_id: c.checkout.providerOrderId,
      amount: c.checkout.amountPaise,
      currency: c.checkout.currency,
      name: c.checkout.name,
      description: c.checkout.description,
      theme: accent.startsWith('#') ? { color: accent } : undefined,
      handler: h.onSigned,
      modal: { ondismiss: h.onDismiss },
    });
    rzp.on('payment.failed', () => undefined); // Checkout shows it and lets them retry.
    rzp.open();
    return;
  }

  if (!c.checkout.token) throw new Error('The gateway gave no payment page. Try again.');

  if (provider === 'cashfree') {
    try {
      await loadCheckout('cashfree');
    } catch {
      // No SDK: Cashfree's hosted page needs it too, so this is a real failure.
      throw new Error("The payment page didn't load (checkout). Check your connection.");
    }
    pendingOnline.save({ studentId, orderId: c.orderId });
    const cf = window.Cashfree!({ mode: c.checkout.sandbox ? 'sandbox' : 'production' });
    const r = await cf.checkout({ paymentSessionId: c.checkout.token, redirectTarget: '_modal' });
    if (r.redirect) return; // Some banks leave the page; /family?paid=… resumes.
    pendingOnline.take(studentId);
    if (r.paymentDetails) h.onConcluded();
    else h.onDismiss();
    return;
  }

  // PhonePe PG: the pay page in an iframe; a redirect if the script won't load.
  try {
    await loadCheckout('phonepe');
  } catch {
    redirect();
    return;
  }
  window.PhonePeCheckout!.transact({
    tokenUrl: c.checkout.token,
    type: 'IFRAME',
    callback: (r) => (r === 'CONCLUDED' ? h.onConcluded() : h.onDismiss()),
  });
}
