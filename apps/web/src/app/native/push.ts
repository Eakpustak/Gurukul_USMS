import { PushNotifications } from '@capacitor/push-notifications';
import { api, unwrap } from '../../lib/api';
import { Phone } from './phone';

/**
 * Notifications on the phone (ADR-030 (8)). Firebase carries only "there's something new" and an
 * id; what it is about is asked for here, after the tap, by the person who is signed in.
 */

/** The channel the server names; people find it under this name in Android's settings. */
const CHANNEL = { id: 'updates', name: 'School updates', importance: 4, visibility: 0 } as const;
const ASKED = 'gurukul.push.asked';

/** Tapped before anyone was signed in (the app was closed): opened as soon as someone is. */
let tapped: { id: string; school: string } | null = null;
let opened: (() => void) | null = null;

/** Once, before the first screen: Android hands over the tap that started the app. */
export function listenForTaps() {
  void PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
    const data = notification.data as { n?: unknown; s?: unknown } | undefined;
    if (typeof data?.n !== 'string' || typeof data.s !== 'string') return;
    tapped = { id: data.n, school: data.s };
    opened?.();
  });
}

/** Opens what was tapped. Another school's or person's notification just opens the app. */
async function openTapped(school: string, go: (path: string) => void) {
  const t = tapped;
  tapped = null;
  if (!t || t.school !== school) return;
  try {
    const path = { id: t.id };
    const n = await unwrap(api.GET('/api/v1/notifications/{id}', { params: { path } }));
    if (!n.readAt) await unwrap(api.POST('/api/v1/notifications/{id}/read', { params: { path } }));
    if (n.link) go(n.link);
  } catch {
    // Not theirs or gone: the inbox has the rest.
  }
}

/** While someone is signed in. Returns how to stop. */
export function followTaps(school: string, go: (path: string) => void) {
  opened = () => void openTapped(school, go);
  opened();
  return () => {
    opened = null;
  };
}

export type PushState = 'on' | 'ask' | 'off';

/** Off: this build has no Firebase, or the person said no; Android's settings can change that. */
export async function pushState(): Promise<PushState> {
  if (!(await Phone.canPush()).ready) return 'off';
  const { receive } = await PushNotifications.checkPermissions();
  if (receive === 'granted') return 'on';
  return receive === 'denied' || localStorage.getItem(ASKED) ? 'off' : 'ask';
}

/** Asked once on this phone, whatever the answer. */
export async function askForPush(): Promise<boolean> {
  localStorage.setItem(ASKED, '1');
  return (await PushNotifications.requestPermissions()).receive === 'granted';
}
export const pushNotNow = () => localStorage.setItem(ASKED, '1');

/** Gives this sign-in's phone to the server; Firebase may change the address at any time. */
export async function startPush(): Promise<() => void> {
  await PushNotifications.createChannel(CHANNEL);
  const listening = await PushNotifications.addListener('registration', ({ value }) => {
    // Failing is fine: it is sent again at the next start.
    void unwrap(api.PUT('/api/v1/notifications/phone', { body: { token: value } })).catch(
      () => undefined,
    );
  });
  await PushNotifications.register();
  return () => void listening.remove();
}

/** Signed out: this phone gets a new address next time, and what is on screen goes. */
export async function stopPush() {
  if (!(await Phone.canPush()).ready) return;
  await PushNotifications.removeAllDeliveredNotifications();
  await PushNotifications.unregister();
}
