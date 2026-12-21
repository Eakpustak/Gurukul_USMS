import { Link, useRouterState } from '@tanstack/react-router';
import { LayoutGrid } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { AuthUser } from '@usms/shared';
import { t } from '../../lib/i18n';
import { iconFor } from '../../lib/icons';
import { currentEntry, litWhen, type NavEntry, type NavGroup } from './nav';

const loadSheet = () => import('./MoreSheet');
/** Behind More; radix Dialog stays off the first page (UX-022). */
const MoreSheet = lazy(() => loadSheet().then((m) => ({ default: m.MoreSheet })));

interface Props {
  /** Home and the person's three daily places (`bottomNav`). */
  bar: NavEntry[];
  core: NavEntry[];
  groups: NavGroup[];
  user: AuthUser;
}

const TAB =
  'flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[0.786rem] short:min-h-11 short:flex-row short:gap-2 text-muted transition-colors data-[status=active]:text-nav-active-text data-[state=open]:text-nav-active-text';

/** Phones and tablets: the bar at the bottom, and everything else on a full screen behind More. */
export function PhoneNav({ bar, core, groups, user }: Props) {
  const [open, setOpen] = useState(false);
  // Fetched the first time More is tapped (or soon after the page settles), then kept so it can
  // close with its movement.
  const [used, setUsed] = useState(false);
  useEffect(() => {
    if (open) setUsed(true);
  }, [open]);
  useEffect(() => {
    const id = setTimeout(() => void loadSheet(), 4000);
    return () => clearTimeout(id);
  }, []);
  const more = useRef<HTMLButtonElement>(null);
  const path = useRouterState({ select: (s) => s.location.pathname });
  const here = currentEntry(
    path,
    groups.flatMap((g) => g.items),
  )?.to;
  return (
    <>
      <nav
        aria-label="Quick"
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-glass pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden print:hidden"
      >
        {bar.map((p) => {
          const Icon = iconFor(p.icon);
          const exact = p.to === '/' || p.to === '/family';
          return (
            <Link
              key={p.to + (p.hash ?? '')}
              to={p.to}
              hash={p.hash}
              activeOptions={{ exact, includeHash: exact }}
              {...litWhen(p.to === here)}
              className={TAB}
            >
              <Icon className="size-5" strokeWidth={1.75} aria-hidden />
              <span className="max-w-full truncate tracking-[-0.01em]">{t(p.label)}</span>
            </Link>
          );
        })}
        <button
          ref={more}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          data-state={open ? 'open' : 'closed'}
          onClick={() => setOpen(true)}
          className={TAB}
        >
          <LayoutGrid className="size-5" strokeWidth={1.75} aria-hidden />
          {t('More')}
        </button>
      </nav>

      {used ? (
        <Suspense fallback={null}>
          <MoreSheet
            open={open}
            onOpenChange={setOpen}
            trigger={more}
            core={core}
            groups={groups}
            user={user}
            here={here}
          />
        </Suspense>
      ) : null}
    </>
  );
}
