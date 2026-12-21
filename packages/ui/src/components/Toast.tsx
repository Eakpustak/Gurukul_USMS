import type * as SonnerModule from 'sonner';
import { useEffect, useState } from 'react';
import { whenIdle } from '../lib/idle.js';

/**
 * Toasts announce via a live region (sonner). Undo toasts replace most confirm dialogs.
 *
 * sonner is ~10 kB gz, so it stays off the first page (UX-022): `toast` here loads it on the
 * first call, and the Toaster mounts once it is loaded (at the first toast, or when the browser
 * is idle). A toast called before the Toaster mounts is not lost: sonner replays active toasts to
 * a Toaster that subscribes late.
 */
type Sonner = typeof SonnerModule;
type SonnerToast = Sonner['toast'];

let sonner: Sonner | null = null;
let loading: Promise<Sonner> | null = null;
const loaded = new Set<() => void>();

function loadSonner(): Promise<Sonner> {
  loading ??= import('sonner').then(
    (m) => {
      sonner = m;
      for (const done of loaded) done();
      return m;
    },
    (err: unknown) => {
      loading = null; // a later toast tries again
      throw err;
    },
  );
  return loading;
}

function later(run: (t: SonnerToast) => unknown) {
  if (sonner) run(sonner.toast);
  else
    loadSonner().then(
      (m) => run(m.toast),
      () => undefined,
    );
}

type Kind = 'success' | 'error' | 'info' | 'warning' | 'message';
const kind =
  <K extends Kind>(k: K) =>
  (...args: Parameters<SonnerToast[K]>): void =>
    later((t) => (t[k] as (...a: Parameters<SonnerToast[K]>) => unknown)(...args));

/** sonner's `toast`, loaded when first used. Calls return nothing: no caller keeps the id. */
export const toast = Object.assign(
  (...args: Parameters<SonnerToast>): void => later((t) => t(...args)),
  {
    success: kind('success'),
    error: kind('error'),
    info: kind('info'),
    warning: kind('warning'),
    message: kind('message'),
    dismiss: (id?: string | number): void => {
      if (sonner) sonner.toast.dismiss(id);
    },
  },
);

export function Toaster({ theme }: { theme: 'dark' | 'light' }) {
  const [m, setM] = useState(sonner);
  useEffect(() => {
    if (m) return;
    const done = () => setM(sonner);
    loaded.add(done);
    const cancel = sonner
      ? () => undefined
      : whenIdle(() => void loadSonner().catch(() => undefined));
    if (sonner) done();
    return () => {
      loaded.delete(done);
      cancel();
    };
  }, [m]);
  if (!m) return null;
  const Sonner = m.Toaster;
  return (
    <Sonner
      theme={theme}
      position="bottom-right"
      closeButton
      toastOptions={{
        classNames: {
          toast:
            '!rounded-[var(--radius-card)] !border !border-border !bg-surface-2 !text-text !shadow-card !font-sans',
          description: '!text-muted',
          actionButton: '!bg-brand !text-on-brand',
        },
      }}
    />
  );
}
