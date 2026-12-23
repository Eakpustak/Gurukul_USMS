import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Blocks, Eye, EyeOff, History, ShieldCheck } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  IndianMobileSchema,
  PARENT_LOGIN_METHOD_LABEL,
  type ParentLoginMethod,
} from '@usms/shared';
import { Button, Field, Input, Logo, RequestIdChip, ThemeSwitch, tabKeys } from '@usms/ui';
import { api, ApiError, unwrap } from '../../lib/api';
import { isApp } from '../../lib/app';
import { useAuth } from '../../lib/auth';
import { bootstrapKey } from '../../lib/bootstrap';
import {
  chosenLanguage,
  LANG_NAME,
  rememberLanguage,
  t,
  useLanguage,
  type Lang,
} from '../../lib/i18n';
import { changeSchool } from '../native/change';
import { savedSchool } from '../native/school';
import { GoogleButton, OrDivider } from './GoogleButton';

const POINTS = [
  {
    Icon: Blocks,
    title: 'Switch on what you need',
    body: 'Attendance, fees, exams and notices arrive as modules.',
  },
  {
    Icon: ShieldCheck,
    title: 'Everyone sees their part',
    body: 'Teachers, accountants and parents get exactly their access.',
  },
  {
    Icon: History,
    title: 'Every change is on record',
    body: 'Who did what, and when, in one audit log.',
  },
];

type Failure = { message: string; requestId?: string };

const failure = (err: unknown): Failure =>
  err instanceof ApiError
    ? {
        message:
          err.status === 429 ? t('Too many attempts. Wait a minute, then try again.') : err.message,
        requestId: err.requestId,
      }
    : { message: t('Can’t reach the server. Check your connection and try again.') };

/** What the sign-in page offers at this school (parent methods, Google). */
const useMethods = () =>
  useQuery({
    queryKey: ['auth', 'methods'],
    queryFn: async () => {
      const m = await unwrap(api.GET('/api/v1/auth/methods'));
      // Google refuses to sign people in on a page inside an app (ADR-030 (7)).
      return isApp ? { ...m, google: null } : m;
    },
    staleTime: 60_000,
  });

/** Google's popup hands back a token; the API checks it and finds the school login. */
function useGoogleSignIn(onDone: () => void) {
  const { signInWithGoogle } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const run = async (credential: string) => {
    setBusy(true);
    setError(null);
    try {
      if (await signInWithGoogle(credential)) onDone();
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

/** Google first (when the school has it on), then an "or" before the other ways in. */
function GoogleBlock({ onDone }: { onDone: () => void }) {
  const methods = useMethods();
  const google = useGoogleSignIn(onDone);
  const clientId = methods.data?.google?.clientId;
  if (!clientId) return null;
  return (
    <div className="flex flex-col gap-4">
      <GoogleButton clientId={clientId} onCredential={google.run} disabled={google.busy} />
      <ErrorBox error={google.error} />
      <OrDivider />
    </div>
  );
}

export function LoginPage() {
  const { signIn, needsCode } = useAuth();
  const navigate = useNavigate();
  const search = useSearch({ from: '/login' });
  // Only same-app paths are honoured (no open redirect).
  const next = () =>
    void navigate({
      to:
        search.redirect?.startsWith('/') && !search.redirect.startsWith('//')
          ? search.redirect
          : '/',
    });
  const [mode, setMode] = useState<'staff' | 'parent'>(
    search.redirect === '/delete-account' ? 'parent' : 'staff', // only parents delete their own
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; requestId?: string } | null>(null);
  const methods = useMethods();
  const qc = useQueryClient();
  // Parents may read this page in a language the school has on (docs/I18N.md); staff in English.
  const offered: Lang[] = ['en', ...(methods.data?.languages ?? [])];
  const [picked, setPicked] = useState(chosenLanguage);
  const parentLang = picked && offered.includes(picked) ? picked : 'en';
  const lang = useLanguage(mode === 'parent' && !needsCode ? parentLang : 'en');
  const pick = (l: Lang) => {
    rememberLanguage(l);
    setPicked(l);
  };
  // A language chosen here becomes the parent's own, so the app opens in it.
  const parentDone = async () => {
    if (picked && offered.includes(picked)) {
      try {
        await unwrap(api.PATCH('/api/v1/me', { body: { locale: picked } }));
        await qc.invalidateQueries({ queryKey: bootstrapKey });
      } catch {
        // Not worth stopping the sign-in for; the language can be changed on the home screen.
      }
    }
    void navigate({ to: '/' });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (await signIn(email, password)) next();
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-dvh bg-bg lg:grid-cols-2">
      <section className="relative isolate hidden flex-col justify-between overflow-hidden border-r border-border bg-surface-1 p-12 lg:flex">
        {/* Hairline grid fading out from the top-left: the only decoration on the page. */}
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-grid [mask-image:radial-gradient(ellipse_80%_70%_at_0%_0%,#000_30%,transparent_75%)]"
        />
        <Brand />

        <div className="flex max-w-md flex-col gap-8">
          <h1 className="text-5xl font-semibold leading-[1.05] tracking-[-0.04em] xl:text-6xl">
            Run your school from one place.
          </h1>
          <ul className="flex flex-col gap-4 text-[1.071rem]">
            {POINTS.map(({ Icon, title, body }) => (
              <li key={title} className="flex gap-3">
                <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md border border-border bg-surface-2 text-text">
                  <Icon className="size-3.5" aria-hidden />
                </span>
                <span>
                  <span className="font-medium">{title}</span>
                  <span className="block text-muted">{body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="text-sm text-muted">विद्या ददाति विनयं · Knowledge gives humility</p>
      </section>

      <section className="flex flex-col px-5 pb-6 pt-[calc(1rem+env(safe-area-inset-top))] sm:px-10 sm:pt-6">
        <div className="flex items-center justify-between">
          <span className="lg:invisible">
            <Brand />
          </span>
          <ThemeSwitch />
        </div>
        {isApp ? <ChosenSchool /> : null}

        {/* From the top on phones, so the keyboard never covers the fields. */}
        <div className="flex flex-1 items-start justify-center py-5 sm:items-center sm:py-12">
          <div className="flex w-full flex-col gap-5 sm:max-w-[360px] sm:gap-6">
            <div
              role="tablist"
              onKeyDown={tabKeys}
              aria-label="Who is signing in"
              className={`${needsCode ? 'hidden' : 'grid'} grid-cols-2 gap-1 rounded-[var(--radius-input)] border border-border bg-surface-1 p-1`}
            >
              {(
                [
                  ['staff', 'School staff'],
                  ['parent', t('Parent')],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  role="tab"
                  type="button"
                  aria-selected={mode === key}
                  tabIndex={mode === key ? 0 : -1}
                  onClick={() => {
                    setMode(key);
                    setError(null);
                  }}
                  className={`min-h-10 rounded-[calc(var(--radius-input)-2px)] text-sm transition-colors focus-visible:outline-none focus-visible:shadow-focus ${
                    mode === key
                      ? 'bg-surface-3 font-medium text-text'
                      : 'text-muted hover:text-text'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {needsCode ? (
              <AuthenticatorCode onDone={next} />
            ) : mode === 'parent' ? (
              <div key={lang} lang={lang} className="flex flex-col gap-5">
                {offered.length > 1 ? (
                  <SignInLanguages choices={offered} now={parentLang} onPick={pick} />
                ) : null}
                <ParentSignIn onDone={() => void parentDone()} />
              </div>
            ) : (
              <form onSubmit={submit} noValidate className="flex flex-col gap-4 sm:gap-6">
                <div className="flex flex-col gap-1.5">
                  <h2 className="text-2xl font-semibold tracking-[-0.03em]">Sign in to Gurukul</h2>
                  <p className="text-sm text-muted">Use the email your school gave you.</p>
                </div>

                <GoogleBlock onDone={next} />

                <div className="flex flex-col gap-4">
                  <Field label="Email">
                    {(p) => (
                      <Input
                        {...p}
                        type="email"
                        inputMode="email"
                        autoComplete="username"
                        autoFocus
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@school.in"
                        className="h-11"
                      />
                    )}
                  </Field>

                  <Field label="Password">
                    {(p) => (
                      <div className="relative">
                        <Input
                          {...p}
                          type={show ? 'text' : 'password'}
                          autoComplete="current-password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="h-11 pr-11"
                        />
                        <button
                          type="button"
                          onClick={() => setShow((v) => !v)}
                          className="absolute right-0.5 top-0.5 grid size-10 place-items-center rounded-md text-muted hover:text-text"
                          aria-label={show ? 'Hide password' : 'Show password'}
                          aria-pressed={show}
                        >
                          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </button>
                      </div>
                    )}
                  </Field>
                </div>

                {error ? (
                  <div
                    role="alert"
                    className="flex flex-col gap-2 rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
                  >
                    <p>{error.message}</p>
                    {error.requestId ? <RequestIdChip id={error.requestId} /> : null}
                  </div>
                ) : null}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={busy}
                  disabled={!email || !password}
                >
                  Sign in
                </Button>

                <p className="text-[0.929rem] text-muted">
                  Forgot your password? Ask your school admin to reset it.
                </p>
              </form>
            )}
          </div>
        </div>

        <p className="text-center text-xs text-muted">
          © EakPustak ·{' '}
          <Link to="/privacy-policy" className="underline underline-offset-2 hover:text-text">
            Privacy policy
          </Link>{' '}
          ·{' '}
          <Link to="/terms" className="underline underline-offset-2 hover:text-text">
            Terms
          </Link>
        </p>
      </section>
    </div>
  );
}

type Method = ParentLoginMethod;

/**
 * Parent sign-in with whatever the school allows (Settings → Parent sign-in): mobile + code,
 * email + code, password (mobile or email), and Google when it's on. The office turns the parent app on for a guardian first.
 */
function ParentSignIn({ onDone }: { onDone: () => void }) {
  const methods = useMethods();
  const offered = methods.data?.parent ?? [];
  const [chosen, setChosen] = useState<Method | null>(null);
  const method = chosen && offered.includes(chosen) ? chosen : offered[0];

  if (methods.isError) {
    return <p className="text-sm text-danger">{t('Can’t load the sign-in options. Try again.')}</p>;
  }
  if (!methods.data) return <div className="h-64" aria-busy />;
  if (!method) {
    return methods.data.google ? (
      <GoogleBlock onDone={onDone} />
    ) : (
      <p className="text-sm text-muted">
        {t('Parent sign-in isn’t available at this school yet. Ask the school office.')}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <GoogleBlock onDone={onDone} />
      {offered.length > 1 ? (
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('Sign in with')}>
          {offered.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={m === method}
              onClick={() => setChosen(m)}
              className={`min-h-9 rounded-full border touch:min-h-11 px-3 text-[0.929rem] transition-colors focus-visible:outline-none focus-visible:shadow-focus ${
                m === method
                  ? 'border-brand bg-brand/10 font-medium text-text'
                  : 'border-border text-muted hover:text-text'
              }`}
            >
              {t(PARENT_LOGIN_METHOD_LABEL[m])}
            </button>
          ))}
        </div>
      ) : null}
      {method === 'email_password' ? (
        <ParentPassword key={method} onDone={onDone} />
      ) : (
        <CodeSignIn
          key={method}
          channel={method === 'phone_otp' ? 'phone' : 'email'}
          onDone={onDone}
        />
      )}
    </div>
  );
}

function ErrorBox({ error }: { error: Failure | null }) {
  return error ? (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
    >
      <p>{error.message}</p>
      {error.requestId ? <RequestIdChip id={error.requestId} /> : null}
    </div>
  ) : null;
}

/** "a@b.in" → email; "98765 43210" / "+91…" → mobile; anything else → not ready yet. */
function loginId(value: string): { email: string } | { phone: string } | null {
  const v = value.trim();
  if (v.includes('@')) return /.+@.+\..+/.test(v) ? { email: v } : null;
  const phone = IndianMobileSchema.safeParse(v);
  return phone.success ? { phone: phone.data } : null;
}

function ParentPassword({ onDone }: { onDone: () => void }) {
  const { signIn } = useAuth();
  const [who, setWho] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const id = loginId(who);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setBusy(true);
    setError(null);
    try {
      if (await signIn(id, password)) onDone();
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 sm:gap-6">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-2xl font-semibold tracking-[-0.03em]">{t('Parent sign-in')}</h2>
        <p className="text-sm text-muted">
          {t(
            'Use the mobile number or email you gave the school, and the password from the school office.',
          )}
        </p>
      </div>
      <Field label={t('Mobile number or email')}>
        {(p) => (
          <Input
            {...p}
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            value={who}
            onChange={(e) => setWho(e.target.value)}
            placeholder={t('98765 43210 or name@example.com')}
            className="h-12"
          />
        )}
      </Field>
      <Field label={t('Password')}>
        {(p) => (
          <div className="relative">
            <Input
              {...p}
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-12 pr-12"
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              className="absolute right-0.5 top-0.5 grid size-11 place-items-center rounded-md text-muted hover:text-text"
              aria-label={show ? t('Hide password') : t('Show password')}
              aria-pressed={show}
            >
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        )}
      </Field>
      <ErrorBox error={error} />
      <Button type="submit" variant="primary" size="lg" loading={busy} disabled={!id || !password}>
        {t('Sign in')}
      </Button>
      <p className="text-[0.929rem] text-muted">
        {t(
          'First time? You’ll choose your own password after signing in. Forgot it? The school office can give you a new one.',
        )}
      </p>
    </form>
  );
}

/** Mobile or email, then the 6-digit code sent to it. */
function CodeSignIn({ channel, onDone }: { channel: 'phone' | 'email'; onDone: () => void }) {
  const { signInWithCode } = useAuth();
  const [to, setTo] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const target = channel === 'phone' ? { phone: to } : { email: to };

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await unwrap(api.POST('/api/v1/auth/otp/request', { body: target }));
      setSent(true);
      setCode('');
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (await signInWithCode(target, code)) onDone();
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  };

  const ready = channel === 'phone' ? to.replace(/\D/g, '').length >= 10 : /.+@.+\..+/.test(to);

  return (
    <form onSubmit={sent ? verify : send} noValidate className="flex flex-col gap-4 sm:gap-6">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-2xl font-semibold tracking-[-0.03em]">
          {sent ? t('Enter your code') : t('Parent sign-in')}
        </h2>
        <p className="text-sm text-muted">
          {sent
            ? t(
                'If {to} is registered with the school, a 6-digit code is on its way. It works for 5 minutes.',
                { to },
              )
            : channel === 'phone'
              ? t('Use the mobile number you gave the school. We’ll text you a code.')
              : t('Use the email you gave the school. We’ll email you a code.')}
        </p>
      </div>

      {sent ? (
        <Field label={t('6-digit code')}>
          {(p) => (
            <Input
              {...p}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="h-12 text-center text-xl tracking-[0.5em] tabular"
            />
          )}
        </Field>
      ) : (
        <Field label={channel === 'phone' ? t('Mobile number') : t('Email')}>
          {(p) => (
            <Input
              {...p}
              type={channel === 'phone' ? 'tel' : 'email'}
              inputMode={channel === 'phone' ? 'tel' : 'email'}
              autoComplete={channel === 'phone' ? 'tel-national' : 'email'}
              autoFocus
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder={channel === 'phone' ? '98765 43210' : 'name@example.com'}
              className="h-12"
            />
          )}
        </Field>
      )}

      <ErrorBox error={error} />

      <Button
        type="submit"
        variant="primary"
        size="lg"
        loading={busy}
        disabled={sent ? code.length !== 6 : !ready}
      >
        {sent ? t('Sign in') : t('Send code')}
      </Button>

      {sent ? (
        <div className="flex justify-between text-[0.929rem]">
          <button
            type="button"
            className="text-muted hover:text-text"
            onClick={() => {
              setSent(false);
              setError(null);
            }}
          >
            {channel === 'phone' ? t('Change number') : t('Change email')}
          </button>
          <button
            type="button"
            className="text-brand-text hover:underline disabled:opacity-50"
            disabled={busy}
            onClick={() => void send()}
          >
            {t('Send a new code')}
          </button>
        </div>
      ) : (
        <p className="text-[0.929rem] text-muted">
          {t('No code? The school office turns the parent app on for you.')}
        </p>
      )}
    </form>
  );
}

/** Second step: the code from the authenticator app, or a recovery code (ADR-027). */
function AuthenticatorCode({ onDone }: { onDone: () => void }) {
  const { finishSignIn, cancelSignIn } = useAuth();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await finishSignIn(code);
      onDone();
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 sm:gap-6">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-2xl font-semibold tracking-[-0.03em]">Enter your code</h2>
        <p className="text-sm text-muted">
          Open your authenticator app and type the code it shows for EakPustak Gurukul.
        </p>
      </div>
      <Field label="Code" hint="No phone with you? Type one of your recovery codes.">
        {(p) => (
          <Input
            {...p}
            autoComplete="one-time-code"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={20}
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="h-12 text-center text-xl tracking-[0.2em] tabular"
          />
        )}
      </Field>
      <ErrorBox error={error} />
      <Button
        type="submit"
        variant="primary"
        size="lg"
        loading={busy}
        disabled={code.trim().length < 6}
      >
        Sign in
      </Button>
      <div className="flex flex-col gap-2 text-[0.929rem] text-muted">
        <button type="button" className="w-fit hover:text-text" onClick={cancelSignIn}>
          Start again
        </button>
        <p>Lost your phone and your recovery codes? Ask your school’s Super Admin to reset it.</p>
      </div>
    </form>
  );
}

/** Languages the school has on, before signing in; each in its own script. */
function SignInLanguages({
  choices,
  now,
  onPick,
}: {
  choices: Lang[];
  now: Lang;
  onPick: (l: Lang) => void;
}) {
  return (
    <div role="group" aria-label={t('Language')} className="flex flex-wrap gap-1">
      {choices.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={l === now}
          onClick={() => onPick(l)}
          className={`min-h-9 rounded-full border touch:min-h-11 px-3 text-sm focus-visible:outline-none focus-visible:shadow-focus ${
            l === now
              ? 'border-brand bg-brand/10 font-medium text-text'
              : 'border-border text-muted hover:text-text'
          }`}
        >
          {LANG_NAME[l]}
        </button>
      ))}
    </div>
  );
}

/** The phone app: which school this is, and the way to another one. */
function ChosenSchool() {
  const change = changeSchool();
  return (
    <div className="mt-6 flex items-center justify-between gap-3 rounded-[var(--radius-input)] border border-border bg-surface-1 px-3 py-2">
      <p className="min-w-0 truncate font-medium">{savedSchool()?.name}</p>
      {change ? (
        <Button variant="ghost" size="sm" onClick={() => void change()}>
          Change school
        </Button>
      ) : null}
    </div>
  );
}

function Brand() {
  return (
    <span className="flex items-center gap-2.5">
      <Logo />
      <span className="text-[1.071rem] font-semibold tracking-[-0.01em]">EakPustak Gurukul</span>
    </span>
  );
}
