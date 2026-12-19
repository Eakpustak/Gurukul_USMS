import { useMutation, useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatPaise, type PayLinkCheckout } from '@usms/shared';
import { Button, Card, Logo, Spinner } from '@usms/ui';
import { api, unwrap } from '../../../lib/api';
import { openCheckout, type RzpSuccess } from '../../../lib/checkout';
import { t, useLanguage, type Lang } from '../../../lib/i18n';

/** Kept in this tab only: the link opens once, but a reload or a bank's page must not lose it. */
const KEPT = 'usms.pay';
interface Kept {
  school: string;
  token: string;
  pay: PayLinkCheckout;
}
const keep = (k: Kept) => sessionStorage.setItem(KEPT, JSON.stringify(k));
function kept(school: string): Kept | null {
  try {
    const k = JSON.parse(sessionStorage.getItem(KEPT) ?? 'null') as Kept | null;
    return k?.school === school ? k : null;
  } catch {
    return null;
  }
}

const langOf = (v: string | null): Lang => (v === 'hi' || v === 'or' ? v : 'en');

/**
 * Where parents pay who tapped Pay in the Android app (ADR-031). The app opens this in the phone's
 * own browser, because bank windows and UPI apps don't work inside an app. No sign-in and no
 * child's name: the link's secret opens one payment, once.
 */
export default function PayPage() {
  const { school = '' } = useParams({ strict: false }) as { school?: string };
  const [url] = useState(() => new URL(window.location.href));
  const token = url.hash.slice(1);
  const lang = useLanguage(
    langOf(url.searchParams.get('lang') ?? sessionStorage.getItem('usms.pay.lang')),
  );
  const [step, setStep] = useState<'ready' | 'paying' | 'checking' | 'paid' | 'failed' | 'waiting'>(
    'ready',
  );

  // Out of the address bar, the history and any screenshot.
  useEffect(() => {
    const asked = url.searchParams.get('lang');
    if (asked) sessionStorage.setItem('usms.pay.lang', langOf(asked));
    window.history.replaceState(window.history.state, '', url.pathname);
  }, [url]);

  const opened = useQuery({
    queryKey: ['pay', school, token],
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async (): Promise<Kept> => {
      const had = kept(school);
      if (!token || had?.token === token) {
        if (had) return had;
        throw new Error(t('This page has nothing to pay. Go back to the app and tap Pay again.'));
      }
      const pay = await unwrap(
        api.POST('/api/v1/fees/online/pay/{school}/open', {
          params: { path: { school } },
          body: { token },
        }),
      );
      const k = { school, token, pay };
      keep(k);
      return k;
    },
  });

  const confirm = useMutation({
    mutationFn: (v: { token: string; r: RzpSuccess | null }) =>
      unwrap(
        api.POST('/api/v1/fees/online/pay/{school}/confirm', {
          params: { path: { school } },
          body: {
            token: v.token,
            ...(v.r
              ? { providerPaymentId: v.r.razorpay_payment_id, signature: v.r.razorpay_signature }
              : {}),
          },
        }),
      ),
    onSuccess: (o) =>
      setStep(o.status === 'paid' ? 'paid' : o.status === 'failed' ? 'failed' : 'waiting'),
    // The gateway also tells the server itself, so this is never the last word.
    onError: () => setStep('waiting'),
  });
  const check = (k: Kept, r: RzpSuccess | null) => {
    setStep('checking');
    confirm.mutate({ token: k.token, r });
  };

  // Back from the bank's or PhonePe's own page.
  const back = url.searchParams.has('back');
  const k = opened.data;
  useEffect(() => {
    if (back && k && k.pay.provider !== 'razorpay') check(k, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [back, k]);

  const [problem, setProblem] = useState<string | null>(null);
  const pay = async () => {
    if (!k) return;
    setProblem(null);
    setStep('paying');
    try {
      await openCheckout(
        k.pay.provider,
        'pay-link',
        { orderId: 'pay-link', checkout: k.pay.checkout },
        {
          onSigned: (r) => check(k, r),
          onConcluded: () => check(k, null),
          onDismiss: () => setStep((s) => (s === 'paying' ? 'ready' : s)),
        },
      );
    } catch {
      setProblem(t('The payment page didn’t load. Check your connection and try again.'));
      setStep('ready');
    }
  };

  return (
    <div key={lang} className="min-h-dvh bg-bg">
      <header className="flex items-center border-b border-border px-4 py-3 sm:px-8">
        <Logo />
      </header>
      <main className="mx-auto flex w-full max-w-md flex-col px-4 py-10">
        <Card className="flex flex-col items-center gap-4 p-6 text-center" aria-live="polite">
          {opened.isPending ? (
            <Busy text={t('Opening the payment page…')} />
          ) : opened.isError ? (
            <Say bad title={t('This link can’t be used')} text={t(opened.error.message)} />
          ) : step === 'checking' ? (
            <Busy text={t('Checking the payment with the bank. Please keep this open.')} />
          ) : step === 'paid' ? (
            <Say
              title={t('Paid. Thank you!')}
              text={t('Close this page to go back to the app. The receipt is there.')}
            />
          ) : step === 'waiting' ? (
            <Say
              title={t('Payment is being checked')}
              text={t(
                'Don’t pay again. Close this page to go back to the app: the receipt appears there once the bank confirms it.',
              )}
            />
          ) : (
            <>
              <h1 className="text-xl font-semibold">{opened.data.pay.checkout.name}</h1>
              <p className="text-muted">{t('School fees')}</p>
              <p className="text-3xl font-semibold tabular">
                {formatPaise(opened.data.pay.totalPaise)}
              </p>
              {step === 'failed' || problem ? (
                <p role="alert" className="text-sm text-danger">
                  {problem ?? t('The payment did not go through.')}
                </p>
              ) : null}
              {/* A tap, not by itself: browsers only let banks open a window after one. */}
              <Button
                className="w-full"
                variant="primary"
                loading={step === 'paying'}
                onClick={() => void pay()}
              >
                {t('Pay {amount}', { amount: formatPaise(opened.data.pay.totalPaise) })}
              </Button>
              <p className="text-xs text-muted">
                {t(
                  'You’ll pay on a secure page (UPI, card or net banking). Card details never reach the school.',
                )}
              </p>
            </>
          )}
        </Card>
      </main>
    </div>
  );
}

const Busy = ({ text }: { text: string }) => (
  <p role="status" className="flex items-center gap-3 py-6 text-sm">
    <Spinner /> {text}
  </p>
);
function Say({ bad, title, text }: { bad?: boolean; title: string; text: string }) {
  const Icon = bad ? CircleAlert : CheckCircle2;
  return (
    <>
      <Icon aria-hidden className={bad ? 'size-10 text-danger' : 'size-10 text-success'} />
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-sm text-muted">{text}</p>
    </>
  );
}
