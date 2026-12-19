import { WifiOff } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { AppVersion, MobileSchool } from '@usms/shared';
import { Button, EmptyState, Logo, useTheme } from '@usms/ui';
import { useAuth } from '../../lib/auth';
import { rememberColours, rememberLight } from '../../lib/school-colours';
import { Phone } from './phone';
import { stopPush } from './push';
import { checkVersion, forgetSchool, rememberSchool } from './school';
import { SchoolPage } from './SchoolPage';
import { setChangeSchool } from './change';

export interface Phoned {
  version: string;
  school: string | null;
  chooseSchool: (slug: string | null) => Promise<void>;
}

/** Everything starts again from the first screen, so nothing of the last school stays in memory. */
const restart = () => window.location.replace('/');

/** What comes before the website's own screens: the version, then the school. */
export function AppGate({ phone, children }: { phone: Phoned; children: ReactNode }) {
  useBars();
  const update = useUpdate(phone.version);
  const [later, setLater] = useState(false);

  useEffect(
    () =>
      setChangeSchool(async () => {
        await stopPush().catch(() => undefined);
        await phone.chooseSchool(null);
        forgetSchool();
        restart();
      }),
    [phone],
  );

  const choose = async (s: MobileSchool) => {
    forgetSchool();
    await phone.chooseSchool(s.slug);
    rememberSchool(s);
    rememberColours(s.colours);
    rememberLight(s.lightShade);
    restart();
  };

  if (update?.update === 'required' && update.storeUrl)
    return <UpdatePage url={update.storeUrl} required />;
  if (update?.update === 'optional' && update.storeUrl && !later)
    return <UpdatePage url={update.storeUrl} onLater={() => setLater(true)} />;
  if (!phone.school) return <SchoolPage onChosen={choose} />;
  return (
    <>
      <OfflineStrip />
      {children}
    </>
  );
}

/** Shown while the first connection fails; nobody is signed out by it. */
export function ConnectionGate({ children }: { children: ReactNode }) {
  const { status, retry } = useAuth();
  if (status === 'loading') return <Waiting />;
  if (status !== 'unreachable') return children;
  return (
    <EmptyState
      className="min-h-dvh bg-bg"
      icon={<WifiOff />}
      title="No connection"
      action={
        <Button variant="primary" onClick={retry}>
          Try again
        </Button>
      }
    >
      Gurukul can’t be reached. You’re still signed in.
    </EmptyState>
  );
}

const Waiting = () => (
  <div className="grid min-h-dvh place-items-center bg-bg" role="status" aria-label="Opening">
    <Logo className="size-20 motion-safe:animate-pulse" />
  </div>
);

function UpdatePage({
  url,
  required,
  onLater,
}: {
  url: string;
  required?: boolean;
  onLater?: () => void;
}) {
  return (
    <EmptyState
      className="min-h-dvh bg-bg"
      icon={<Logo />}
      title={required ? 'Update Gurukul to continue' : 'A new version is ready'}
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild variant="primary">
            <a href={url}>Open Google Play</a>
          </Button>
          {onLater ? (
            <Button variant="ghost" onClick={onLater}>
              Later
            </Button>
          ) : null}
        </div>
      }
    >
      {required
        ? 'This version no longer works with your school.'
        : 'It takes a minute and you stay signed in.'}
    </EmptyState>
  );
}

function OfflineStrip() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const set = () => setOnline(navigator.onLine);
    window.addEventListener('online', set);
    window.addEventListener('offline', set);
    return () => {
      window.removeEventListener('online', set);
      window.removeEventListener('offline', set);
    };
  }, []);
  return online ? null : (
    <p role="status" className="sticky top-0 z-50 bg-surface-3 px-4 py-1.5 text-center text-sm">
      No connection. What you see may be old.
    </p>
  );
}

function useUpdate(version: string) {
  const [v, setV] = useState<AppVersion | null>(null);
  useEffect(() => {
    let alive = true;
    void checkVersion(version).then((r) => alive && setV(r));
    return () => {
      alive = false;
    };
  }, [version]);
  return v;
}

/** The clock and navigation strips take the page's background, whatever the theme. */
function useBars() {
  const { resolved } = useTheme();
  useEffect(() => {
    const c = document.createElement('canvas').getContext('2d');
    if (!c) return;
    c.fillStyle = getComputedStyle(document.body).backgroundColor;
    c.fillRect(0, 0, 1, 1);
    const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
    const color = `#${[r!, g!, b!].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
    void Phone.bars({ color, dark: resolved === 'dark' }).catch(() => undefined);
  }, [resolved]);
}
