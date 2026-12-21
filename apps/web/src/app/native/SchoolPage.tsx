import { ArrowLeft, QrCode } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { MobileSchool } from '@usms/shared';
import { Button, Field, Input, Logo, ThemeSwitch } from '@usms/ui';
import { apiUrl, publicUrl } from '../../lib/address';
import { phoneBrowser } from '../../lib/documents';
import { ApiError } from '../../lib/api-error';
import { scanQr } from './phone';
import { findSchool, schoolCode } from './school';

const problem = (e: unknown) =>
  e instanceof ApiError
    ? e.status === 404
      ? 'No school has this code. Check it with the school office.'
      : e.status === 429
        ? 'Too many tries. Wait a minute, then try again.'
        : e.message
    : 'Can’t reach Gurukul. Check your connection and try again.';

/** First start: which school. A code or its QR only, so nobody can list the schools (ADR-030). */
export function SchoolPage({ onChosen }: { onChosen: (s: MobileSchool) => Promise<void> }) {
  const [code, setCode] = useState('');
  const [found, setFound] = useState<MobileSchool | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(problem(e));
    } finally {
      setBusy(false);
    }
  };
  const find = (text: string) => {
    const c = schoolCode(text);
    if (!c) {
      setError('That isn’t a school code. It looks like “my-school”.');
      return;
    }
    setCode(c);
    void run(async () => setFound(await findSchool(c)));
  };
  const scan = async () => {
    setError(null);
    try {
      const text = await scanQr();
      if (text !== null) find(text);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-bg px-5 py-6">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2.5">
          <Logo />
          <span className="text-[1.071rem] font-semibold tracking-[-0.01em]">Gurukul</span>
        </span>
        <ThemeSwitch />
      </div>
      <main className="mx-auto flex w-full max-w-[360px] flex-1 flex-col justify-center gap-6 py-12">
        {found ? (
          <Confirm
            school={found}
            busy={busy}
            onBack={() => {
              setFound(null);
              setError(null);
            }}
            onYes={() => void run(() => onChosen(found))}
          />
        ) : (
          <form
            noValidate
            className="flex flex-col gap-6"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              find(code);
            }}
          >
            <div className="flex flex-col gap-1.5">
              <h1 className="text-2xl font-semibold tracking-[-0.03em]">Find your school</h1>
              <p className="text-sm text-muted">Use the code or QR code your school gave you.</p>
            </div>
            <Field label="School code">
              {(p) => (
                <Input
                  {...p}
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={40}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="my-school"
                  className="h-12"
                />
              )}
            </Field>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={busy}
              disabled={!code.trim()}
            >
              Continue
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={busy}
              onClick={() => void scan()}
            >
              <QrCode className="size-4" aria-hidden /> Scan QR code
            </Button>
          </form>
        )}
        {error ? (
          <p
            role="alert"
            className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
          >
            {error}
          </p>
        ) : null}
      </main>
      <p className="text-center text-xs text-muted">
        © EakPustak · <OutLink path="/privacy-policy">Privacy policy</OutLink> ·{' '}
        <OutLink path="/terms">Terms</OutLink>
      </p>
    </div>
  );
}

function Confirm({
  school,
  busy,
  onYes,
  onBack,
}: {
  school: MobileSchool;
  busy: boolean;
  onYes: () => void;
  onBack: () => void;
}) {
  const [logo, setLogo] = useState(school.logoUrl);
  useEffect(() => setLogo(school.logoUrl), [school.logoUrl]);
  return (
    <div className="flex flex-col items-center gap-6 text-center">
      {logo ? (
        <img
          src={apiUrl(logo)}
          alt=""
          className="size-24 rounded-2xl bg-white object-contain p-2"
          onError={() => setLogo(null)}
        />
      ) : null}
      <div className="flex flex-col gap-1.5">
        <h1 className="text-2xl font-semibold tracking-[-0.03em] text-balance">{school.name}</h1>
        <p className="text-sm text-muted">Is this your school?</p>
      </div>
      <div className="flex w-full flex-col gap-3">
        <Button variant="primary" size="lg" loading={busy} onClick={onYes}>
          Yes, continue
        </Button>
        <Button variant="ghost" size="lg" disabled={busy} onClick={onBack}>
          <ArrowLeft className="size-4" aria-hidden /> Use another code
        </Button>
      </div>
    </div>
  );
}

/** No web pages before a school is chosen: the phone's browser shows ours. */
function OutLink({ path, children }: { path: string; children: string }) {
  return (
    <a
      href={publicUrl(path)}
      onClick={(e) => {
        const open = phoneBrowser();
        if (!open) return;
        e.preventDefault();
        void open(publicUrl(path));
      }}
      className="underline underline-offset-2"
    >
      {children}
    </a>
  );
}
