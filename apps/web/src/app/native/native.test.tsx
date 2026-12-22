import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@usms/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { scan } = vi.hoisted(() => ({ scan: vi.fn() }));
vi.mock('./phone', async (real) => ({ ...(await real<object>()), scanQr: scan }));
import { onBack, onLink } from './hardware';
import { fileName } from './phone';
import { checkVersion, forgetSchool, rememberSchool, savedSchool, schoolCode } from './school';
import { SchoolPage } from './SchoolPage';
import { forgetful } from './start';
import { setDevice } from '../../lib/documents';

const SCHOOL = {
  slug: 'green-valley',
  name: 'Green Valley',
  logoUrl: null,
  colours: null,
  lightShade: 'soft',
};
const answer = (status: number, body: unknown) =>
  vi.fn(
    async (..._a: unknown[]) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
  );

beforeEach(() => {
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as never;
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
});

describe('choosing a school', () => {
  const show = () => {
    const onChosen = vi.fn(async () => undefined);
    render(
      <ThemeProvider>
        <SchoolPage onChosen={onChosen} />
      </ThemeProvider>,
    );
    return onChosen;
  };
  const type = (v: string) => {
    fireEvent.change(screen.getByLabelText('School code'), { target: { value: v } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  };

  it('finds it by code, shows its name and asks before choosing it', async () => {
    const f = answer(200, SCHOOL);
    vi.stubGlobal('fetch', f);
    const onChosen = show();
    type(' Green-Valley ');
    expect(await screen.findByText('Green Valley')).toBeTruthy();
    expect((f.mock.calls[0]![1] as RequestInit).body).toBe('{"code":"green-valley"}');
    expect(onChosen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, continue' }));
    await waitFor(() => expect(onChosen).toHaveBeenCalledWith(SCHOOL));
  });

  it('says so when no school has the code, and when there is no connection', async () => {
    vi.stubGlobal('fetch', answer(404, { title: 'Not found', status: 404 }));
    show();
    type('nobody');
    expect((await screen.findByRole('alert')).textContent).toContain('No school has this code');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('failed'))),
    );
    type('nobody');
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('Check your connection'),
    );
  });

  it('takes a scanned code, and never goes to a scanned address', async () => {
    const f = answer(200, SCHOOL);
    vi.stubGlobal('fetch', f);
    show();
    scan.mockResolvedValueOnce('https://evil.example/green-valley');
    fireEvent.click(screen.getByRole('button', { name: 'Scan QR code' }));
    expect((await screen.findByRole('alert')).textContent).toContain('isn’t a school code');
    expect(f).not.toHaveBeenCalled();
    scan.mockResolvedValueOnce('green-valley');
    fireEvent.click(screen.getByRole('button', { name: 'Scan QR code' }));
    expect(await screen.findByText('Green Valley')).toBeTruthy();
  });

  it('opens the privacy policy and terms in the phone’s browser, before any school is chosen', () => {
    const browser = vi.fn(async () => undefined);
    setDevice({ save() {}, open: async () => {}, print() {}, page() {}, browser });
    show();
    fireEvent.click(screen.getByRole('link', { name: 'Privacy policy' }));
    expect(browser).toHaveBeenCalledWith(expect.stringMatching(/\/privacy-policy$/));
    fireEvent.click(screen.getByRole('link', { name: 'Terms' }));
    expect(browser).toHaveBeenCalledWith(expect.stringMatching(/\/terms$/));
  });

  it('keeps nothing of a school after changing it, except light or dark', () => {
    expect(schoolCode('a b')).toBeNull();
    rememberSchool(SCHOOL);
    expect(savedSchool()).toEqual({ slug: 'green-valley', name: 'Green Valley' });
    localStorage.setItem('usms.theme', 'light');
    localStorage.setItem('usms.timetable.section', 'x');
    sessionStorage.setItem('usms.fees.online', 'x');
    forgetSchool();
    expect(savedSchool()).toBeNull();
    expect({ ...localStorage }).toEqual({ 'usms.theme': 'light' });
    expect(sessionStorage.length).toBe(0);
  });
});

it('opens anyway when the version check fails', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Promise.reject(new TypeError('failed'))),
  );
  expect(await checkVersion('1.0.0')).toBeNull();
  vi.stubGlobal('fetch', answer(500, {}));
  expect(await checkVersion('1.0.0')).toBeNull();
});

it('gives files the right ending', () => {
  expect(fileName('report-cards.pdf', 'application/pdf')).toBe('report-cards.pdf');
  expect(fileName('Worksheet 3', 'application/pdf')).toBe('Worksheet 3.pdf');
  expect(fileName('thing', 'application/zip')).toBe('thing');
});

describe('the Back button', () => {
  const router = { history: { push: vi.fn(), back: vi.fn() } };
  beforeEach(() => vi.clearAllMocks());

  it('closes an open dialog first', () => {
    const leave = vi.fn();
    const keys: string[] = [];
    document.body.innerHTML = '<div role="dialog"><button>x</button></div>';
    document.addEventListener('keydown', (e) => keys.push(e.key), { once: true });
    onBack(router, leave, true);
    expect(keys).toEqual(['Escape']);
    expect(router.history.back).not.toHaveBeenCalled();
    expect(leave).not.toHaveBeenCalled();
  });

  it('goes back, and leaves from a first page', () => {
    const leave = vi.fn();
    window.history.replaceState(null, '', '/homework');
    onBack(router, leave, true);
    expect(router.history.back).toHaveBeenCalledOnce();
    onBack(router, leave, false);
    window.history.replaceState(null, '', '/');
    onBack(router, leave, true);
    expect(leave).toHaveBeenCalledTimes(2);
  });
});

it('opens our own new-tab links in the app and leaves other sites alone', () => {
  const router = { history: { push: vi.fn(), back: vi.fn() } };
  const click = (html: string) => {
    document.body.innerHTML = html;
    const e = new MouseEvent('click', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'target', { value: document.querySelector('a') });
    onLink(e, router, () => undefined);
    return e.defaultPrevented;
  };
  expect(click('<a target="_blank" href="/fees/receipts/1?x=1">r</a>')).toBe(true);
  expect(router.history.push).toHaveBeenCalledWith('/fees/receipts/1?x=1');
  expect(click('<a target="_blank" href="https://example.org/x">r</a>')).toBe(false);
  expect(click('<a href="/fees">r</a>')).toBe(false);
  vi.stubGlobal('fetch', answer(500, {}));
  vi.stubGlobal(
    'open',
    vi.fn(() => null),
  );
  expect(click('<a target="_blank" href="/api/v1/files/abc?sig=1">r</a>')).toBe(true);
});

it('signing out clears what was opened, after the session has ended', async () => {
  const done: string[] = [];
  const session = {
    signOut: async () => void done.push('signed out'),
  } as unknown as Parameters<typeof forgetful>[0];
  await forgetful(session, async () => void done.push('cleared')).signOut();
  expect(done).toEqual(['signed out', 'cleared']);
  // An older app without this still signs out.
  await forgetful(session, () => Promise.reject(new Error('not implemented'))).signOut();
});
