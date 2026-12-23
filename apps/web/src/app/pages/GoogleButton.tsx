import { useEffect, useRef, useState } from 'react';
import { t } from '../../lib/i18n';

/** The slice of Google Identity Services we use (https://accounts.google.com/gsi/client). */
interface Gsi {
  accounts: {
    id: {
      initialize(opts: {
        client_id: string;
        callback: (res: { credential?: string }) => void;
        ux_mode?: 'popup';
        auto_select?: boolean;
        cancel_on_tap_outside?: boolean;
        use_fedcm_for_button?: boolean;
      }): void;
      renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
      disableAutoSelect(): void;
    };
  };
}
declare global {
  interface Window {
    google?: Gsi;
  }
}

const SRC = 'https://accounts.google.com/gsi/client';
let loading: Promise<Gsi> | null = null;

function loadGsi(): Promise<Gsi> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  loading ??= new Promise<Gsi>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SRC;
    s.async = true;
    s.onload = () => (window.google ? resolve(window.google) : reject(new Error('no gsi')));
    s.onerror = () => {
      loading = null;
      s.remove();
      reject(new Error('gsi failed to load'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

const isDark = () => document.documentElement.dataset.theme !== 'light';

/**
 * "Sign in with Google" in Google's own button (their brand rules ask for it). Popup mode, no
 * One Tap, no auto-select: people choose it. We get an ID token and hand it to the API.
 */
export function GoogleButton({
  clientId,
  onCredential,
  disabled,
}: {
  clientId: string;
  onCredential: (credential: string) => void;
  disabled?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const cb = useRef(onCredential);
  cb.current = onCredential;
  const [failed, setFailed] = useState(false);
  const [dark, setDark] = useState(isDark);

  // Follow the theme switch (it sets data-theme on <html>).
  useEffect(() => {
    const mo = new MutationObserver(() => setDark(isDark()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    let alive = true;
    loadGsi()
      .then((g) => {
        if (!alive || !box.current) return;
        g.accounts.id.initialize({
          client_id: clientId,
          callback: (res) => res.credential && cb.current(res.credential),
          ux_mode: 'popup',
          auto_select: false,
          cancel_on_tap_outside: true,
          use_fedcm_for_button: true,
        });
        box.current.replaceChildren();
        g.accounts.id.renderButton(box.current, {
          type: 'standard',
          theme: dark ? 'filled_black' : 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          logo_alignment: 'center',
          width: Math.min(400, Math.max(200, box.current.offsetWidth || 360)),
        });
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [clientId, dark]);

  if (failed) {
    return (
      <p className="text-center text-[0.929rem] text-muted">
        {t('Google sign-in couldn’t load. Check your connection, or sign in another way.')}
      </p>
    );
  }
  return (
    <div
      ref={box}
      aria-busy={disabled}
      className={`flex min-h-11 w-full justify-center ${disabled ? 'pointer-events-none opacity-60' : ''}`}
    />
  );
}

/** "or" between the Google button and the other ways in. */
export function OrDivider() {
  return (
    <div className="flex items-center gap-3 text-[0.929rem] text-muted" aria-hidden>
      <span className="h-px flex-1 bg-border" />
      {t('or')}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
