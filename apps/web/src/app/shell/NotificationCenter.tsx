import { Link } from '@tanstack/react-router';
import { Bell } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { Button } from '@usms/ui';
import { t } from '../../lib/i18n';
import { useNotifications } from '../../lib/queries';

/** The short list and its popover load after the shell (UX-022). */
const NotificationPopover = lazy(() =>
  import('./NotificationPanel').then((m) => ({ default: m.NotificationPopover })),
);

/**
 * The bell, with the unread count. Phones open the whole Notifications page; a wide screen opens
 * the short list (NotificationPanel). Until that has loaded the same bell stands in, and a press
 * opens the list as soon as it arrives.
 */
export function NotificationCenter() {
  const mine = useNotifications();
  const unread = mine.data?.unread ?? 0;
  const [pressed, setPressed] = useState(false);

  const label = (
    <>
      {/* Text, not aria-label: the spoken name then can't differ from the badge shown. */}
      <span className="sr-only">
        {unread ? t('Notifications, {n} unread', { n: unread }) : t('Notifications')}
      </span>
      <Bell />
      {unread ? (
        <span
          aria-hidden
          className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[0.714rem] font-semibold leading-none text-on-brand ring-2 ring-bg"
        >
          {unread > 9 ? '9+' : unread}
        </span>
      ) : null}
    </>
  );

  return (
    <>
      {/* Phones open the whole page; a wide screen has room for the short list. */}
      <Button asChild variant="ghost" size="icon" className="relative lg:hidden">
        <Link to="/notifications">{label}</Link>
      </Button>
      <Suspense
        fallback={
          <Button
            variant="ghost"
            size="icon"
            className="relative hidden lg:inline-flex"
            aria-haspopup="dialog"
            onClick={() => setPressed(true)}
          >
            {label}
          </Button>
        }
      >
        <NotificationPopover label={label} openAtStart={pressed} />
      </Suspense>
    </>
  );
}
