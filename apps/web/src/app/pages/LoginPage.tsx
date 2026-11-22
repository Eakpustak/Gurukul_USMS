import { useNavigate, useSearch } from '@tanstack/react-router';
import { Eye, EyeOff } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button, DiyaMark, Field, Input, RequestIdChip } from '@usms/ui';
import { ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';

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
    <div className="relative isolate grid min-h-dvh overflow-hidden lg:grid-cols-[1.15fr_1fr]">
      {/* Aurora spans the page so the glass card has light to frost. The one loud moment in the app. */}
      <div aria-hidden className="absolute inset-0 -z-10 bg-bg">
        <div className="aurora-blob absolute -left-[10%] top-[8%] size-[55vmax] rounded-full bg-brand/30 blur-[110px]" />
        <div className="aurora-blob absolute left-[38%] top-[34%] size-[40vmax] rounded-full bg-pink/20 blur-[120px]" />
        <div className="aurora-blob absolute -bottom-[20%] left-[5%] size-[42vmax] rounded-full bg-saffron/25 blur-[120px]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_30%_50%,transparent_0,var(--bg)_80%)] opacity-70" />
      </div>
      <section className="relative flex min-h-[38vh] flex-col justify-between px-6 py-8 sm:px-10 lg:min-h-dvh lg:px-14 lg:py-12">
        <div className="flex items-center gap-3">
          <DiyaMark className="size-9" />
          <span className="font-display text-lg font-semibold">EakPusta Gurukul</span>
        </div>

        <div className="max-w-xl py-10 lg:py-0">
          <h1 className="font-display text-[40px] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-6xl lg:text-7xl">
            The whole school,
            <br />
            one calm place.
          </h1>
          <p className="mt-5 max-w-md text-base text-muted sm:text-lg">
            Attendance, fees, exams and notices, switched on as your school needs them.
          </p>
        </div>

        <p className="hidden text-sm text-muted lg:block">
          विद्या ददाति विनयं · Knowledge gives humility
        </p>
      </section>

      <section className="flex items-center justify-center px-5 py-10 sm:px-10">
        <form
          onSubmit={submit}
          noValidate
          className="flex w-full max-w-sm flex-col gap-5 rounded-[var(--radius-dialog)] border border-border bg-surface-1/80 p-6 shadow-card backdrop-blur-xl sm:p-8"
        >
          <div className="flex flex-col gap-1">
            <h2 className="text-2xl font-semibold">Sign in</h2>
            <p className="text-sm text-muted">Use the email your school gave you.</p>
          </div>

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
                className="h-12"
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
                  className="h-12 pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  className="absolute right-1 top-1 grid size-10 place-items-center rounded-lg text-muted hover:text-text"
                  aria-label={show ? 'Hide password' : 'Show password'}
                  aria-pressed={show}
                >
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            )}
          </Field>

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
            className="shadow-glow"
          >
            Sign in
          </Button>

          <p className="text-center text-[13px] text-muted">
            Forgot your password? Ask your school admin to reset it.
          </p>
        </form>
      </section>
    </div>
  );
}
