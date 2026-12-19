import { apiFetch, urlFetch } from './api';

/**
 * Saving, opening and printing. A browser has downloads, tabs and a print window; the phone app
 * (ADR-030) has none of them and puts its own in with `setDevice`. Screens call the functions at
 * the bottom and never `window.print()`, `window.open()` or a download link of their own.
 */
export interface Device {
  save: (file: Blob, name: string) => Promise<void> | void;
  /** `load` fetches the file; opening must start before it, inside the click. */
  open: (load: () => Promise<Blob>, name: string) => Promise<void>;
  print: () => void;
  /** Another page of ours, beside this one if there is room. */
  page: (path: string) => void;
  /**
   * Only the app has it: an address in the phone's own browser, over the app. Payments need it,
   * because bank windows and UPI apps don't work inside an app (ADR-031).
   */
  browser?: (url: string) => Promise<void>;
  /** Only the app has it: the camera reads a book's barcode; null when closed. */
  barcode?: () => Promise<string | null>;
}

const browser: Device = {
  save(file, name) {
    const url = URL.createObjectURL(file);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
  async open(load) {
    // The tab is opened inside the click, so pop-up blockers allow it.
    const tab = window.open('', '_blank');
    try {
      const url = URL.createObjectURL(await load());
      if (tab) tab.location.href = url;
      else window.location.assign(url);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      tab?.close();
      throw e;
    }
  },
  print: () => window.print(),
  page: (path) => void window.open(path, '_blank'),
};

let device = browser;
/** The phone app calls this once, before anything else runs. */
export function setDevice(d: Device) {
  device = d;
}

/** A file from the API, with the in-memory token (a plain link can't send it). */
async function load(path: string, failed: string): Promise<Response> {
  return checked(await apiFetch(path), failed);
}
async function checked(res: Response, failed: string) {
  if (!res.ok) {
    const problem = (await res.json().catch(() => null)) as { detail?: string } | null;
    throw new Error(problem?.detail ?? `${failed} (${res.status}).`);
  }
  return res;
}

/** Saves a file the API sends, e.g. `/reports/….csv`. */
export async function downloadFile(
  path: string,
  name: string,
  /** Use the name the server gives it, if any. */
  opts: { serverName?: boolean } = {},
) {
  const res = await load(path, "The file didn't download");
  const sent = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1];
  await device.save(await res.blob(), (opts.serverName && sent) || name);
}

/** Opens a PDF the API makes, e.g. `/payroll/my/payslips/….pdf`. */
export const openPdf = (path: string) =>
  device.open(
    async () => (await load(path, "The file didn't open")).blob(),
    path.split('?')[0]!.split('/').pop()!,
  );

/** A file link from the API, in the phone's viewer. The link itself is the permission. */
export const openFile = (url: string, name: string) =>
  device.open(
    async () => (await checked(await urlFetch(url), "The file didn't open")).blob(),
    name,
  );

export const saveBlob = (file: Blob, name: string) => device.save(file, name);
export const printPage = () => device.print();
export const openPage = (path: string) => device.page(path);
/** The phone's browser in the app; undefined on the website, which is in one already. */
export const phoneBrowser = () => device.browser;
export const barcodeCamera = () => device.barcode;
