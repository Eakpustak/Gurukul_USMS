import { useNavigate, useSearch } from '@tanstack/react-router';
import { Blocks, Eye, EyeOff, History, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button, Field, Input, Logo, RequestIdChip, ThemeSwitch } from '@usms/ui';
import { ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';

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

export function LoginPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const search = useSearch({ from: '/login' });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; requestId?: string } | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
      // Only same-app paths are honoured (no open redirect).
      const to =
        search.redirect?.startsWith('/') && !search.redirect.startsWith('//')
          ? search.redirect
          : '/';
      await navigate({ to });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? {
              message:
                err.status === 429
                  ? 'Too many attempts. Wait a minute, then try again.'
                  : err.message,
              requestId: err.requestId,
            }
          : { message: "Can't reach the server. Check your connection and try again." },
      );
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
          <ul className="flex flex-col gap-4 text-[15px]">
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

      <section className="flex flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <span className="lg:invisible">
            <Brand />
          </span>
          <ThemeSwitch />
        </div>

        <div className="flex flex-1 items-center justify-center py-12">
          <form onSubmit={submit} noValidate className="flex w-full max-w-[360px] flex-col gap-6">
            <div className="flex flex-col gap-1.5">
              <h2 className="text-2xl font-semibold tracking-[-0.03em]">Sign in to Gurukul</h2>
              <p className="text-sm text-muted">Use the email your school gave you.</p>
            </div>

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

            <p className="text-[13px] text-muted">
              Forgot your password? Ask your school admin to reset it.
            </p>
          </form>
        </div>

        <p className="text-center text-xs text-muted">© EakPustak</p>
      </section>
    </div>
  );
}

function Brand() {
  return (
    <span className="flex items-center gap-2.5">
      <Logo className="size-7" />
      <span className="text-[15px] font-semibold tracking-[-0.01em]">EakPustak Gurukul</span>
    </span>
  );
}
