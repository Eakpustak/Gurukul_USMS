import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, CreditCard, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  GENDER_LABEL,
  RELATIONS,
  RELATION_LABEL,
  formatPaise,
  type OnlineConfirm,
  type PublicApplication,
  type PublicApplicationDone,
  type PublicSubmissionStatus,
} from '@usms/shared';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Logo,
  Skeleton,
  ThemeSwitch,
  inputClass,
} from '@usms/ui';
import { ApiError, api, unwrap } from '../../../lib/api';
import { openCheckout } from '../../../lib/checkout';

/**
 * Public admission form (admissions.md §4, slice 4): no sign-in. The parent's mobile is checked
 * with a code; the school's consent is ticked before sending. A class with a form fee the school
 * takes online is paid for when sending (slice 7): the application arrives once paid.
 */

/** After sending: the number, or a form waiting for its fee (with what went wrong, if anything). */
type Phase =
  | { kind: 'form' }
  | {
      kind: 'sent';
      number: string;
      classLabel: string;
      receiptNo: string | null;
      feeDuePaise: number | null;
    }
  | { kind: 'waiting'; id: string; classLabel: string; checking: boolean; message: string | null };

const confirmPayment = (id: string, body: OnlineConfirm) =>
  unwrap(
    api.POST('/api/v1/admissions/public/payments/{id}/confirm', {
      params: { path: { id } },
      body: body as never,
    }),
  ) as Promise<PublicSubmissionStatus>;
const paymentStatus = (id: string) =>
  unwrap(
    api.GET('/api/v1/admissions/public/payments/{id}', { params: { path: { id } } }),
  ) as Promise<PublicSubmissionStatus>;
const payAgain = (id: string) =>
  unwrap(
    api.POST('/api/v1/admissions/public/payments/{id}', { params: { path: { id } } }),
  ) as Promise<PublicApplicationDone>;

const fieldErrors = (err: unknown) =>
  Object.fromEntries(
    (
      (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
        path?: string;
        message: string;
      }>
    ).map((x) => [String(x.path ?? '').replace(/^\/?body[./]?/, ''), x.message]),
  );

const EMPTY = {
  classId: '',
  firstName: '',
  lastName: '',
  dob: '',
  gender: '',
  previousSchool: '',
  guardianName: '',
  guardianRelation: '',
  phone: '',
  guardianEmail: '',
  note: '',
  code: '',
};
type Form = typeof EMPTY;

export default function ApplyPage() {
  const form = useQuery({
    queryKey: ['admissions', 'public-form'],
    retry: false,
    queryFn: () => unwrap(api.GET('/api/v1/admissions/public/form')),
  });
  const [f, setF] = useState<Form>(EMPTY);
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [codeSent, setCodeSent] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'form' });

  /** Where a paid-for form stands: sent, still checking (poll a little), or not paid. */
  const settle = useCallback(async (id: string, first: Promise<PublicSubmissionStatus>) => {
    let s: PublicSubmissionStatus;
    try {
      s = await first;
      for (let i = 0; s.status === 'pending' && i < 10; i++) {
        setPhase({ kind: 'waiting', id, classLabel: s.classLabel, checking: true, message: null });
        await new Promise((r) => setTimeout(r, 3000));
        s = await paymentStatus(id);
      }
    } catch (err) {
      setPhase({
        kind: 'waiting',
        id,
        classLabel: '',
        checking: false,
        message: err instanceof Error ? err.message : 'Something went wrong.',
      });
      return;
    }
    if (s.status === 'sent')
      setPhase({
        kind: 'sent',
        number: s.number!,
        classLabel: s.classLabel,
        receiptNo: s.receiptNo,
        feeDuePaise: null,
      });
    else
      setPhase({
        kind: 'waiting',
        id,
        classLabel: s.classLabel,
        checking: false,
        message:
          s.status === 'failed'
            ? (s.failureReason ?? 'The payment did not go through.')
            : 'We haven’t had the payment yet. If money left your account, it will show here soon.',
      });
  }, []);

  /** Opens the school's payment page for a form waiting for its fee. */
  const checkoutFor = useCallback(
    async (done: Extract<PublicApplicationDone, { status: 'pay' }>) => {
      const id = done.submissionId;
      setPhase({
        kind: 'waiting',
        id,
        classLabel: done.classLabel,
        checking: false,
        message: null,
      });
      try {
        await openCheckout(done.checkout.provider, id, done.checkout, {
          onSigned: (r) =>
            void settle(
              id,
              confirmPayment(id, {
                providerPaymentId: r.razorpay_payment_id,
                signature: r.razorpay_signature,
              }),
            ),
          onConcluded: () => void settle(id, confirmPayment(id, {})),
          onDismiss: () =>
            setPhase({
              kind: 'waiting',
              id,
              classLabel: done.classLabel,
              checking: false,
              message: 'Not paid yet. Your application is sent once the form fee is paid.',
            }),
        });
      } catch (err) {
        setPhase({
          kind: 'waiting',
          id,
          classLabel: done.classLabel,
          checking: false,
          message: err instanceof Error ? err.message : 'The payment page didn’t open.',
        });
      }
    },
    [settle],
  );

  // Back from a bank's page (redirect checkout): check that form's payment.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('paid');
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;
    window.history.replaceState(null, '', window.location.pathname);
    void settle(id, confirmPayment(id, {}));
  }, [settle]);
  const chosen = form.data?.classes.find((c) => c.id === f.classId);
  const set = (k: keyof Form) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  useEffect(() => {
    if (form.data) document.title = `Apply for admission · ${form.data.school}`;
  }, [form.data]);

  const sendCode = useMutation({
    mutationFn: (phone: string) =>
      unwrap(api.POST('/api/v1/admissions/public/code', { body: { phone } })),
  });
  const submit = useMutation({
    mutationFn: (body: PublicApplication) =>
      unwrap(api.POST('/api/v1/admissions/public/applications', { body: body as never })),
  });

  const askCode = () => {
    setCodeError(null);
    sendCode.mutate(f.phone, {
      onSuccess: () => setCodeSent(f.phone),
      onError: (err) => setCodeError(fieldErrors(err).phone ?? err.message),
    });
  };

  const send = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const missing: Record<string, string> = {};
    if (!f.classId) missing.classId = 'Choose the class';
    if (!f.gender) missing.gender = 'Choose a gender';
    if (!f.guardianRelation) missing.guardianRelation = 'Choose the relation';
    if (!codeSent) missing.code = 'Ask for a code first';
    if (!consent) missing.consent = 'Tick the box to agree';
    if (Object.keys(missing).length) return setErrors(missing);
    setErrors({});
    submit.mutate(
      {
        classId: f.classId,
        firstName: f.firstName,
        lastName: f.lastName,
        dob: f.dob,
        gender: f.gender as PublicApplication['gender'],
        previousSchool: f.previousSchool,
        guardianName: f.guardianName,
        guardianRelation: f.guardianRelation as PublicApplication['guardianRelation'],
        phone: codeSent!,
        guardianEmail: f.guardianEmail,
        note: f.note,
        code: f.code,
        consent: true,
      },
      {
        onSuccess: (done) => {
          if (done.status === 'sent')
            setPhase({
              kind: 'sent',
              number: done.number,
              classLabel: done.classLabel,
              receiptNo: null,
              feeDuePaise: done.formFeeDuePaise,
            });
          else void checkoutFor(done);
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          setErrors(fe);
          setFormError(Object.keys(fe).length ? null : err.message);
        },
      },
    );
  };

  return (
    <div className="min-h-dvh bg-bg">
      <header className="flex items-center justify-between border-b border-border px-4 py-3 sm:px-8">
        <Logo />
        <ThemeSwitch />
      </header>
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-8 sm:px-6">
        {form.isPending ? (
          <Skeleton className="h-96" />
        ) : form.isError ? (
          form.error instanceof ApiError && form.error.status === 404 ? (
            <Card>
              <EmptyState title="Online admissions aren’t open">
                This school isn’t taking applications online right now. Please contact the school
                office.
              </EmptyState>
            </Card>
          ) : (
            <ErrorState detail={form.error.message} onRetry={() => void form.refetch()} />
          )
        ) : phase.kind === 'waiting' ? (
          <Card className="flex flex-col items-center gap-3 p-8 text-center" aria-live="polite">
            <CreditCard aria-hidden className="size-10 text-muted" />
            <h1 className="text-2xl font-semibold">
              {phase.checking || !phase.message ? 'Checking your payment…' : 'Form fee not paid'}
            </h1>
            {phase.message ? <p>{phase.message}</p> : null}
            {!phase.checking ? (
              <Button
                variant="primary"
                onClick={() => {
                  setPhase({ ...phase, checking: true, message: null });
                  payAgain(phase.id)
                    .then((d) => (d.status === 'pay' ? checkoutFor(d) : undefined))
                    .catch((err: Error) =>
                      setPhase({ ...phase, checking: false, message: err.message }),
                    );
                }}
              >
                Pay the form fee
              </Button>
            ) : null}
          </Card>
        ) : phase.kind === 'sent' ? (
          <Card className="flex flex-col items-center gap-3 p-8 text-center">
            <CheckCircle2 aria-hidden className="size-10 text-success" />
            <h1 className="text-2xl font-semibold">Application received</h1>
            <p>
              Your application number is <strong className="font-mono">{phase.number}</strong> for{' '}
              {phase.classLabel}, {form.data.year}.
            </p>
            {phase.receiptNo ? (
              <p>
                Form fee paid online, receipt{' '}
                <strong className="font-mono">{phase.receiptNo}</strong>.
              </p>
            ) : null}
            {phase.feeDuePaise ? (
              <p>
                Please pay the form fee of <strong>{formatPaise(phase.feeDuePaise)}</strong> at the
                school office.
              </p>
            ) : null}
            <p className="text-muted">
              {form.data.school} will contact you on your mobile. Keep the number for your records.
            </p>
            <Button
              variant="outline"
              onClick={() => {
                setPhase({ kind: 'form' });
                submit.reset();
                setF((x) => ({
                  ...EMPTY,
                  guardianName: x.guardianName,
                  guardianRelation: x.guardianRelation,
                  guardianEmail: x.guardianEmail,
                }));
                setCodeSent(null);
                setConsent(false);
              }}
            >
              Apply for another child
            </Button>
          </Card>
        ) : (
          <>
            <div>
              <p className="text-sm text-muted">{form.data.school}</p>
              <h1 className="text-[2rem] font-semibold leading-tight">
                Apply for admission, {form.data.year}
              </h1>
              {form.data.intro ? (
                <p className="mt-2 whitespace-pre-line">{form.data.intro}</p>
              ) : null}
            </div>
            <form onSubmit={send} noValidate className="flex flex-col gap-6">
              <Card className="flex flex-col gap-4 p-5">
                <h2 className="font-medium">Child</h2>
                <Field label="Class" error={errors.classId}>
                  {(p) => (
                    <select
                      {...p}
                      className={inputClass}
                      value={f.classId}
                      onChange={set('classId')}
                    >
                      <option value="">Choose…</option>
                      {form.data.classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                          {c.formFeePaise ? ` · form fee ${formatPaise(c.formFeePaise)}` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                {chosen?.formFeePaise ? (
                  <p className="text-sm text-muted">
                    {chosen.payOnline
                      ? `Form fee ${formatPaise(chosen.formFeePaise)}${chosen.onlineFeePaise ? ` + ${formatPaise(chosen.onlineFeePaise)} online charge` : ''}, paid online when you send. Not refundable.`
                      : `Form fee ${formatPaise(chosen.formFeePaise)}, paid at the school office. Not refundable.`}
                  </p>
                ) : null}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="First name" error={errors.firstName}>
                    {(p) => (
                      <Input
                        {...p}
                        autoComplete="off"
                        value={f.firstName}
                        onChange={set('firstName')}
                      />
                    )}
                  </Field>
                  <Field label="Last name" hint="Optional" error={errors.lastName}>
                    {(p) => (
                      <Input
                        {...p}
                        autoComplete="off"
                        value={f.lastName}
                        onChange={set('lastName')}
                      />
                    )}
                  </Field>
                  <Field label="Date of birth" error={errors.dob}>
                    {(p) => <Input {...p} type="date" value={f.dob} onChange={set('dob')} />}
                  </Field>
                  <Field label="Gender" error={errors.gender}>
                    {(p) => (
                      <select
                        {...p}
                        className={inputClass}
                        value={f.gender}
                        onChange={set('gender')}
                      >
                        <option value="">Choose…</option>
                        {Object.entries(GENDER_LABEL).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                </div>
                <Field label="Previous school" hint="Optional" error={errors.previousSchool}>
                  {(p) => (
                    <Input {...p} value={f.previousSchool} onChange={set('previousSchool')} />
                  )}
                </Field>
              </Card>

              <Card className="flex flex-col gap-4 p-5">
                <h2 className="font-medium">Parent or guardian</h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Your name" error={errors.guardianName}>
                    {(p) => (
                      <Input
                        {...p}
                        autoComplete="name"
                        value={f.guardianName}
                        onChange={set('guardianName')}
                      />
                    )}
                  </Field>
                  <Field label="Relation to the child" error={errors.guardianRelation}>
                    {(p) => (
                      <select
                        {...p}
                        className={inputClass}
                        value={f.guardianRelation}
                        onChange={set('guardianRelation')}
                      >
                        <option value="">Choose…</option>
                        {RELATIONS.map((r) => (
                          <option key={r} value={r}>
                            {RELATION_LABEL[r]}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                  <Field label="Email" hint="Optional" error={errors.guardianEmail}>
                    {(p) => (
                      <Input
                        {...p}
                        type="email"
                        autoComplete="email"
                        value={f.guardianEmail}
                        onChange={set('guardianEmail')}
                      />
                    )}
                  </Field>
                </div>
                <Field label="Anything the school should know" hint="Optional" error={errors.note}>
                  {(p) => (
                    <textarea
                      {...p}
                      rows={2}
                      maxLength={500}
                      className={inputClass}
                      value={f.note}
                      onChange={set('note')}
                    />
                  )}
                </Field>
              </Card>

              <Card className="flex flex-col gap-4 p-5">
                <h2 className="font-medium">Your mobile</h2>
                <p className="text-sm text-muted">
                  We send a code to check it. The school will contact you on this number.
                </p>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-48 flex-1">
                    <Field label="Mobile number" error={codeError ?? errors.phone}>
                      {(p) => (
                        <Input
                          {...p}
                          inputMode="tel"
                          autoComplete="tel-national"
                          value={f.phone}
                          onChange={(e) => {
                            set('phone')(e);
                            setCodeSent(null);
                          }}
                        />
                      )}
                    </Field>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    loading={sendCode.isPending}
                    disabled={!f.phone.trim()}
                    onClick={askCode}
                  >
                    {codeSent ? 'Send again' : 'Send code'}
                  </Button>
                </div>
                {codeSent ? (
                  <Field
                    label="Code from the SMS"
                    hint="It expires in 10 minutes"
                    error={errors.code}
                  >
                    {(p) => (
                      <Input
                        {...p}
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={form.data.codeLength}
                        className="w-40 font-mono tracking-widest"
                        value={f.code}
                        onChange={set('code')}
                      />
                    )}
                  </Field>
                ) : errors.code ? (
                  <p className="text-sm text-danger">{errors.code}</p>
                ) : null}
              </Card>

              <label className="flex items-start gap-3 rounded-[var(--radius-card)] border border-border bg-surface-1 p-4 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-[var(--color-brand)]"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  aria-describedby={errors.consent ? 'consent-error' : undefined}
                />
                <span>
                  <ShieldCheck aria-hidden className="mr-1 inline size-4 align-[-3px] text-muted" />
                  {form.data.consent}
                  {errors.consent ? (
                    <span id="consent-error" className="mt-1 block text-danger">
                      {errors.consent}
                    </span>
                  ) : null}
                </span>
              </label>

              {formError ? (
                <p role="alert" className="text-sm text-danger">
                  {formError}
                </p>
              ) : null}
              <Button type="submit" variant="primary" size="lg" loading={submit.isPending}>
                {chosen?.payOnline && chosen.formFeePaise
                  ? `Pay ${formatPaise(chosen.formFeePaise + chosen.onlineFeePaise)} and send`
                  : 'Send application'}
              </Button>
            </form>
          </>
        )}
      </main>
    </div>
  );
}
