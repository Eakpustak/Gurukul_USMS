import { Browser } from '@capacitor/browser';
import { registerPlugin } from '@capacitor/core';
import type { SecureStore } from '../../lib/app-session';
import type { Device } from '../../lib/documents';

/** Our own native part: android/app/src/main/java/com/eakpustak/gurukul/PhonePlugin.java. */
interface PhonePlugin {
  get(o: { key: string }): Promise<{ value?: string }>;
  set(o: { key: string; value: string }): Promise<void>;
  remove(o: { key: string }): Promise<void>;
  stage(o: { name: string; data: string }): Promise<void>;
  open(o: { name: string; mime: string }): Promise<{ opened: boolean }>;
  save(o: { name: string; mime: string }): Promise<{ saved: boolean }>;
  print(o: { name: string }): Promise<void>;
  /** Deletes opened documents, photos taken here and the page cache. */
  forget(): Promise<void>;
  /** This build has Firebase's settings; without them asking for an address would crash. */
  canPush(): Promise<{ ready: boolean }>;
  bars(o: { color: string; dark: boolean }): Promise<void>;
}
export const Phone = registerPlugin<PhonePlugin>('Phone');

/** Called directly: the package's own wrapper brings a whole web scanner the app never uses. */
interface Scanner {
  scanBarcode(o: Record<string, unknown>): Promise<{ ScanResult: string }>;
}
const Scanner = registerPlugin<Scanner>('CapacitorBarcodeScanner');

export const keystore: SecureStore = {
  get: async (key) => (await Phone.get({ key })).value ?? null,
  set: (key, value) => Phone.set({ key, value }),
  remove: (key) => Phone.remove({ key }),
};

const EXTENSION: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'text/csv': 'csv',
};
const mimeOf = (file: Blob) => file.type.split(';')[0]!.trim() || 'application/octet-stream';

/** Other apps choose by the ending, so a file always has the right one. */
export function fileName(name: string, mime: string) {
  const ext = EXTENSION[mime];
  return !ext || name.toLowerCase().endsWith(`.${ext}`) ? name : `${name}.${ext}`;
}

const base64 = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve((r.result as string).split(',')[1] ?? '');
    r.onerror = () => reject(new Error("The file couldn't be read."));
    r.readAsDataURL(file);
  });

async function stage(file: Blob, name: string) {
  const mime = mimeOf(file);
  const named = fileName(name, mime);
  await Phone.stage({ name: named, data: await base64(file) });
  return { name: named, mime };
}

export const phoneDevice = (go: (path: string) => void): Device => ({
  async save(file, name) {
    await Phone.save(await stage(file, name));
  },
  async open(load, name) {
    const f = await stage(await load(), name);
    // No app for this kind of file: the person can still keep it.
    if (!(await Phone.open(f)).opened) await Phone.save(f);
  },
  print: () => void Phone.print({ name: document.title }),
  page: go,
  browser: (url) => Browser.open({ url }),
  barcode: () => scan(17, 'Point the camera at the barcode on the book'), // 17: every kind of code
});

/** What the camera read, or null when the person closed it. */
export const scanQr = () => scan(0, 'Point the camera at your school’s QR code'); // QR codes only

async function scan(hint: number, scanInstructions: string): Promise<string | null> {
  try {
    const r = await Scanner.scanBarcode({
      hint,
      scanInstructions,
      scanButton: false,
      scanText: ' ',
      cameraDirection: 1,
      scanOrientation: 3,
      cancelButtonAccessibilityLabel: 'Close the camera',
      android: { scanningLibrary: 'zxing' },
    });
    return r.ScanResult || null;
  } catch (e) {
    // 0006 is "closed by the person"; anything else (no permission, no camera) they should know.
    if ((e as { code?: string }).code === 'OS-PLUG-BARC-0006') return null;
    throw new Error('The camera didn’t open. Allow it in the phone’s settings, or type the code.', {
      cause: e,
    });
  }
}
