import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

type Fn = (e: unknown) => void;
const m = vi.hoisted(() => ({
  on: new Map<string, (e: unknown) => void>(),
  receive: 'prompt',
  ready: true,
  calls: [] as string[],
  auth: { status: 'signed-in', user: { mustChangePassword: false } } as {
    status: string;
    user: { mustChangePassword: boolean } | null;
  },
  asked: [] as string[],
  notes: {} as Record<string, { readAt: string | null; link: string | null }>,
}));
vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: {
    addListener: async (name: string, fn: Fn) => {
      m.on.set(name, fn);
      return { remove: async () => void m.on.delete(name) };
    },
    checkPermissions: async () => ({ receive: m.receive }),
    requestPermissions: async () => {
      m.calls.push('ask');
      return { receive: (m.receive = 'granted') };
    },
    createChannel: async () => void m.calls.push('channel'),
    register: async () => {
      m.calls.push('register');
      m.on.get('registration')?.({ value: 'phone-address' });
    },
    unregister: async () => void m.calls.push('unregister'),
    removeAllDeliveredNotifications: async () => void m.calls.push('clear'),
  },
}));
vi.mock('./phone', () => ({ Phone: { canPush: async () => ({ ready: m.ready }) } }));
vi.mock('../../lib/auth', () => ({ useAuth: () => m.auth }));
vi.mock('../../lib/api', () => ({
  unwrap: (p: Promise<unknown>) => p,
  api: {
    GET: async (_u: string, o: { params: { path: { id: string } } }) => {
      const n = m.notes[o.params.path.id];
      if (!n) throw new Error('404');
      return n;
    },
    POST: async (_u: string, o: { params: { path: { id: string } } }) =>
      void m.asked.push(`read ${o.params.path.id}`),
    PUT: async (_u: string, o: { body: { token: string } }) =>
      void m.asked.push(`phone ${o.body.token}`),
  },
}));
import { listenForTaps } from './push';
import { PushSetup } from './PushSetup';

const go = vi.fn();
const tap = (n: string, s = 'green-valley') =>
  m.on.get('pushNotificationActionPerformed')!({ notification: { data: { n, s } } });
const show = () => render(<PushSetup school="green-valley" go={go} />);

beforeEach(() => {
  m.on.clear();
  m.calls = [];
  m.asked = [];
  m.receive = 'prompt';
  m.ready = true;
  m.auth = { status: 'signed-in', user: { mustChangePassword: false } };
  m.notes = { n1: { readAt: null, link: '/family' } };
  go.mockClear();
  localStorage.clear();
});

it('asks once, then gives the phone to the server', async () => {
  const first = show();
  fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
  await waitFor(() => expect(m.asked).toEqual(['phone phone-address']));
  expect(m.calls).toEqual(['ask', 'channel', 'register']);
  first.unmount();

  m.receive = 'prompt';
  show();
  await act(async () => undefined);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('"Not now" is remembered and nothing is registered', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
  expect(m.calls).toEqual([]);
  expect(localStorage.getItem('gurukul.push.asked')).toBe('1');
});

it('does nothing in a build without Firebase, or before the password is changed', async () => {
  m.ready = false;
  const a = show();
  await act(async () => undefined);
  a.unmount();
  m.ready = true;
  m.receive = 'granted';
  m.auth.user!.mustChangePassword = true;
  show();
  await act(async () => undefined);
  expect(m.calls).toEqual([]);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('opens what was tapped, also when the tap started the app', async () => {
  m.receive = 'granted';
  listenForTaps();
  tap('n1');
  const a = show();
  await waitFor(() => expect(go).toHaveBeenCalledWith('/family'));
  expect(m.asked).toContain('read n1');
  go.mockClear();
  tap('n1', 'another-school');
  tap('someone-elses');
  await act(async () => undefined);
  expect(go).not.toHaveBeenCalled();
  a.unmount();
});

it('signing out takes the phone back', async () => {
  m.receive = 'granted';
  const a = show();
  await waitFor(() => expect(m.calls).toContain('register'));
  m.auth = { status: 'signed-out', user: null };
  a.rerender(<PushSetup school="green-valley" go={go} />);
  await waitFor(() => expect(m.calls).toContain('unregister'));
  expect(m.calls).toContain('clear');
  expect(m.on.has('registration')).toBe(false);
});
