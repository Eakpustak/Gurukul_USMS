import { App } from '@capacitor/app';
import { isFileLink } from '../../lib/address';
import { openFile } from '../../lib/documents';

type Router = { history: { push: (path: string) => void; back: () => void } };

const HOME = ['/', '/login', '/family'];

/** The phone's Back: closes what is open, then goes back, and leaves the app from a first page. */
export function onBack(router: Router, leave: () => void, canGoBack: boolean) {
  const open = document.querySelector(
    '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
  );
  if (open) {
    const target = open.contains(document.activeElement) ? document.activeElement! : open;
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  } else if (!canGoBack || HOME.includes(window.location.pathname)) leave();
  else router.history.back();
}

/**
 * Links that open a new tab on the website. Our own pages open here, and files open in the phone's
 * viewer instead of a browser, which would keep the address. Other sites go to the browser.
 */
export function onLink(e: MouseEvent, router: Router, failed: (err: Error) => void) {
  const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
  if (!a || e.defaultPrevented) return;
  if (isFileLink(a.href)) {
    e.preventDefault();
    openFile(a.href, a.download || a.textContent?.trim() || 'document').catch(failed);
  } else if (a.target === '_blank' && a.host === window.location.host) {
    e.preventDefault();
    router.history.push(a.pathname + a.search + a.hash);
  }
}

export function listenToPhone(router: Router, failed: (err: Error) => void) {
  const link = (e: MouseEvent) => onLink(e, router, failed);
  document.addEventListener('click', link);
  const back = App.addListener('backButton', ({ canGoBack }) =>
    onBack(router, () => void App.minimizeApp(), canGoBack),
  );
  return () => {
    document.removeEventListener('click', link);
    void back.then((h) => h.remove());
  };
}
