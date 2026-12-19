import { useEffect, useState } from 'react';
import { Button, Dialog, DialogContent } from '@usms/ui';
import { useAuth } from '../../lib/auth';
import { t } from '../../lib/i18n';
import { askForPush, followTaps, pushNotNow, pushState, startPush, stopPush } from './push';

/** Phone notifications follow the sign-in: on after it (asked once), off at sign-out. */
export function PushSetup({ school, go }: { school: string; go: (path: string) => void }) {
  const { status, user } = useAuth();
  // A temporary password comes first; the API refuses everything else until it's changed.
  const signedIn = status === 'signed-in' && !user?.mustChangePassword;
  const [ask, setAsk] = useState(false);
  const [on, setOn] = useState(false);

  useEffect(() => (signedIn ? followTaps(school, go) : undefined), [signedIn, school, go]);

  useEffect(() => {
    if (status === 'signed-out') {
      setOn(false);
      setAsk(false);
      void stopPush().catch(() => undefined);
    }
    if (!signedIn) return;
    let alive = true;
    void pushState()
      .then((s) => {
        if (!alive) return;
        setOn(s === 'on');
        setAsk(s === 'ask');
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [status, signedIn]);

  useEffect(() => {
    if (!on || !signedIn) return;
    let stop: (() => void) | null = null;
    let alive = true;
    void startPush()
      .then((s) => (alive ? (stop = s) : s()))
      .catch(() => undefined);
    return () => {
      alive = false;
      stop?.();
    };
  }, [on, signedIn]);

  const notNow = () => {
    pushNotNow();
    setAsk(false);
  };
  return (
    <Dialog open={ask} onOpenChange={(open) => !open && notNow()}>
      <DialogContent
        title={t('Turn on notifications?')}
        description={t(
          'Hear about school updates when the app is closed. Your phone shows only that something is new, never names or details.',
        )}
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={notNow}>
            {t('Not now')}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              setAsk(false);
              void askForPush()
                .then(setOn)
                .catch(() => undefined);
            }}
          >
            {t('Turn on')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
