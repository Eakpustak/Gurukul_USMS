import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('./api', () => ({ apiFetch }));
import { downloadFile, openPdf, saveBlob, setDevice } from './documents';

let saved: Array<{ name: string; href: string }>;
const order: string[] = [];
beforeEach(() => {
  saved = [];
  order.length = 0;
  apiFetch.mockReset();
  apiFetch.mockImplementation(async () => {
    order.push('fetch');
    return new Response('x', {
      headers: { 'content-disposition': 'attachment; filename="s.csv"' },
    });
  });
  URL.createObjectURL = () => 'blob:1';
  URL.revokeObjectURL = () => undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ name: this.download, href: this.href });
  });
});
afterEach(() => vi.restoreAllMocks());

describe('documents in a browser', () => {
  it('downloads with the page’s name, or the server’s when asked', async () => {
    await downloadFile('/expenses/export.csv', 'mine.csv');
    await downloadFile('/data/imports/1/errors.csv', 'mine.csv', { serverName: true });
    expect(saved.map((s) => s.name)).toEqual(['mine.csv', 's.csv']);
    expect(apiFetch).toHaveBeenCalledWith('/expenses/export.csv');
    expect(document.querySelector('a')).toBeNull();
  });

  it('opens the tab before fetching, and closes it when the file can’t be had', async () => {
    const tab = { location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockImplementation(() => {
      order.push('tab');
      return tab as unknown as Window;
    });
    await openPdf('/payroll/my/payslips/1.pdf');
    expect(order).toEqual(['tab', 'fetch']);
    expect(tab.location.href).toBe('blob:1');
    apiFetch.mockResolvedValue(Response.json({ detail: 'Not approved yet.' }, { status: 409 }));
    await expect(openPdf('/payroll/my/payslips/1.pdf')).rejects.toThrow('Not approved yet.');
    expect(tab.close).toHaveBeenCalledOnce();
  });
});

describe('documents in the phone app', () => {
  it('go to the phone’s own save, open and print', async () => {
    const device = {
      save: vi.fn(),
      open: vi.fn(async (load: () => Promise<Blob>) => void (await load())),
      print: vi.fn(),
      page: vi.fn(),
    };
    setDevice(device);
    await saveBlob(new Blob(['a']), 'a.csv');
    await openPdf('/exams/results/1/report-cards.pdf?studentId=2');
    expect(device.save).toHaveBeenCalledWith(expect.any(Blob), 'a.csv');
    expect(device.open).toHaveBeenCalledWith(expect.any(Function), 'report-cards.pdf');
    expect(saved).toHaveLength(0);
  });
});
