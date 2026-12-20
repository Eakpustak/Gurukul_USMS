import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CORE_PERMISSIONS, type Bootstrap } from '@usms/shared';
import { waitingFor, type ClientModule } from '../module-kit';
import { clientModules } from '../../modules/_registry.gen';
import { feeWaiting } from '../../modules/fees/dashboard';
import { pick, quickActions } from './data';
import { WaitingForYou } from './parts';

vi.mock('@tanstack/react-router', async (real) => ({
  ...(await real<object>()),
  Link: ({ to, search, children }: { to: string; search: object; children: ReactNode }) => (
    <a href={`${to}${JSON.stringify(search)}`}>{children}</a>
  ),
}));
afterEach(cleanup);

const boot = (permissions: string[], keys: string[]) =>
  ({ permissions, modules: keys.map((key) => ({ key, enabled: true })) }) as unknown as Bootstrap;
const show = (ui: ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>,
  );
const entry = (
  key: string,
  rows: { count: number; label: string; to: string }[],
  load = vi.fn(() => Promise.resolve(1)),
) => waitingFor({ order: 1, permission: 'a:b:c', queryKey: [key], load, rows: () => rows });

describe('dashboard', () => {
  it('quick actions: only with the permission and the module on, in order, six at most', () => {
    const cmd = (id: string, order: number, permission?: string) => ({
      id,
      label: id,
      to: `/${id}`,
      permission,
      quick: { order, label: id, icon: 'bus' },
    });
    const modules: ClientModule[] = [
      { key: 'x', commands: [cmd('late', 90), cmd('no', 1, 'x:y:z'), cmd('first', 2, 'a:b:c')] },
      { key: 'off', commands: [cmd('off', 3)] },
      { key: 'many', commands: [10, 11, 12, 13, 14, 15].map((n) => cmd(`m${n}`, n)) },
    ];
    expect(quickActions(boot(['a:b:c'], ['x', 'many']), modules).map((c) => c.id)).toEqual([
      'first',
      'm10',
      'm11',
      'm12',
      'm13',
      'm14',
    ]);
  });

  it('the work of one desk stays off the dashboard of those who oversee the school', () => {
    const modules: ClientModule[] = [
      {
        key: 'x',
        commands: [
          {
            id: 'lend',
            label: 'l',
            to: '/l',
            quick: { order: 1, label: 'l', icon: 'bus', desk: true },
          },
        ],
      },
    ];
    expect(quickActions(boot([], ['x']), modules)).toHaveLength(1);
    expect(quickActions(boot([CORE_PERMISSIONS.auditRead], ['x']), modules)).toHaveLength(0);
  });

  it('every module entry has a unique id and asks for a permission', async () => {
    const parts = await Promise.all(
      clientModules.flatMap((m) => (m.dashboard ? [m.dashboard().then((d) => d.dashboard)] : [])),
    );
    const numbers = parts.flatMap((p) => p.numbers);
    expect(new Set(numbers.map((n) => n.id)).size).toBe(numbers.length);
    for (const x of [...numbers, ...parts.flatMap((p) => p.waiting)])
      expect(x.permission).toBeTruthy();
    expect(pick(parts, [])).toEqual({ waiting: [], numbers: [] });
  });

  it('lists what waits, leaves zeros out and asks a shared endpoint once', async () => {
    const load = vi.fn(() => Promise.resolve(1));
    show(
      <WaitingForYou
        loading={false}
        items={[
          entry('a', [{ count: 3, label: 'leave requests', to: '/leave?tab=requests' }], load),
          entry('a', [{ count: 0, label: 'nothing here', to: '/x' }], load),
        ]}
      />,
    );
    const link = await screen.findByRole('link', { name: /3\s*leave requests/ });
    expect(link.getAttribute('href')).toBe('/leave{"tab":"requests"}');
    expect(screen.queryByText('nothing here')).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('says so when nothing waits, and never when a part failed to load', async () => {
    const one = show(<WaitingForYou loading={false} items={[entry('a', [])]} />);
    expect(await screen.findByText(/Nothing is waiting/)).toBeTruthy();
    one.unmount();
    show(
      <WaitingForYou
        loading={false}
        items={[
          entry('a', []),
          entry(
            'b',
            [],
            vi.fn(() => Promise.reject(new Error('down'))),
          ),
        ]}
      />,
    );
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/Nothing is waiting/)).toBeNull();
  });

  it('fees: what the caller cannot act on (null) counts as nothing', () => {
    const rows = feeWaiting({
      chequesPending: 2,
      concessionsPending: null,
      adjustmentsPending: 1,
      creditRefundsPending: null,
      creditRefundsToPay: 0,
      cashDaysAwaiting: null,
      refundsFailed: null,
      onlineToCheck: 0,
    }).filter((r) => r.count);
    expect(rows.map((r) => `${r.count} ${r.label}`)).toEqual([
      '2 cheques to clear',
      '1 charge or reduction to approve',
    ]);
  });
});
