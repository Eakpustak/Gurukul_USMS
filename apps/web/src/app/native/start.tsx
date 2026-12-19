import { App } from '@capacitor/app';
import { createAppSession } from '../../lib/app-session';
import { setDevice } from '../../lib/documents';
import { setSession, type SessionTransport } from '../../lib/session';
import type { Phoned } from './AppGate';
import { listenToPhone } from './hardware';
import { listenForTaps } from './push';
import { keystore, Phone, phoneDevice } from './phone';

type Router = Parameters<typeof listenToPhone>[0];

/** A phone may be shared: signing out also clears what the last person opened. */
export const forgetful = (s: SessionTransport, forget: () => Promise<void>): SessionTransport => ({
  ...s,
  signOut: async () => {
    await s.signOut();
    await forget().catch(() => undefined);
  },
});

/** Before the first screen: the phone's own storage, files and buttons take the browser's place. */
export async function startPhone(router: Router, failed: (e: Error) => void): Promise<Phoned> {
  const [session, info] = await Promise.all([createAppSession(keystore), App.getInfo()]);
  setSession(forgetful(session.transport, () => Phone.forget()));
  setDevice(phoneDevice((path) => router.history.push(path)));
  listenToPhone(router, failed);
  listenForTaps();
  return { version: info.version, school: session.school(), chooseSchool: session.chooseSchool };
}

export { AppGate, ConnectionGate } from './AppGate';
export { PushSetup } from './PushSetup';
