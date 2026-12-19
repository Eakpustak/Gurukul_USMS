import { App } from '@capacitor/app';
import { createAppSession } from '../../lib/app-session';
import { setDevice } from '../../lib/documents';
import { setSession } from '../../lib/session';
import type { Phoned } from './AppGate';
import { listenToPhone } from './hardware';
import { listenForTaps } from './push';
import { keystore, phoneDevice } from './phone';

type Router = Parameters<typeof listenToPhone>[0];

/** Before the first screen: the phone's own storage, files and buttons take the browser's place. */
export async function startPhone(router: Router, failed: (e: Error) => void): Promise<Phoned> {
  const [session, info] = await Promise.all([createAppSession(keystore), App.getInfo()]);
  setSession(session.transport);
  setDevice(phoneDevice((path) => router.history.push(path)));
  listenToPhone(router, failed);
  listenForTaps();
  return { version: info.version, school: session.school(), chooseSchool: session.chooseSchool };
}

export { AppGate, ConnectionGate } from './AppGate';
export { PushSetup } from './PushSetup';
