import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@usms/ui';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  browser: undefined as undefined | ((url: string) => Promise<void>),
  checkout: vi.fn(),
  post: vi.fn(),
  start: vi.fn(),
  confirm: vi.fn(),
  order: { id: 'o1', status: 'created', receipt: null, failureReason: null } as object,
}));
vi.mock('../../lib/documents', () => ({ phoneBrowser: () => m.browser }));
vi.mock('../../lib/checkout', () => ({ openCheckout: m.checkout }));
vi.mock('../../lib/api', () => ({ api: { POST: m.post }, unwrap: (p: Promise<unknown>) => p }));
vi.mock('./api', () => ({
  useStartOnlinePayment: () => ({ mutateAsync: m.start }),
  useConfirmOnlinePayment: () => ({ mutate: m.confirm }),
  useOnlineOrderStatus: (_s: string, id: string | null) => ({ data: id ? m.order : undefined }),
}));
vi.mock('@tanstack/react-router', () => ({
  useParams: () => ({ school: 'green-valley' }),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
}));
import PayOnlineDialog from './PayOnlineDialog';
import PayPage from './routes/PayPage';

const SECRET = 's'.repeat(43);
const PAY = {
  provider: 'phonepe',
  totalPaise: 600_000,
  checkout: { name: 'Green Valley', token: 'https://pay.test/1' },
};
const press = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  m.browser = undefined;
  m.order = { id: 'o1', status: 'created', receipt: null, failureReason: null };
  m.start.mockResolvedValue({ orderId: 'o1', payPath: `/pay/green-valley#${SECRET}` });
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('the page the app opens', () => {
  const show = (at: string) => {
    window.history.replaceState(null, '', at);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ThemeProvider>
          <PayPage />
        </ThemeProvider>
      </QueryClientProvider>,
    );
  };
  const asked = (what: string) => m.post.mock.calls.filter(([path]) => path.endsWith(what));

  it('opens the link once, hides its secret, and survives a reload', async () => {
    m.post.mockResolvedValue(PAY);
    show(`/pay/green-valley#${SECRET}`);
    expect(await screen.findByText('Green Valley')).toBeTruthy();
    expect(window.location.href).not.toContain(SECRET);
    expect(m.checkout).not.toHaveBeenCalled(); // only after a tap
    cleanup();
    show('/pay/green-valley');
    expect(await screen.findByText('Green Valley')).toBeTruthy();
    expect(asked('/open')).toHaveLength(1);
  });

  it('asks the server after paying, and after coming back from the bank’s own page', async () => {
    m.post.mockImplementation(async (p: string) =>
      p.endsWith('/open') ? PAY : { status: 'paid' },
    );
    m.checkout.mockImplementation(async (_p, _s, _c, h) => h.onConcluded());
    show(`/pay/green-valley#${SECRET}`);
    fireEvent.click(await screen.findByRole('button', { name: /^Pay/ }));
    expect(await screen.findByText('Paid. Thank you!')).toBeTruthy();
    cleanup();
    show('/pay/green-valley?back=1');
    expect(await screen.findByText('Paid. Thank you!')).toBeTruthy();
    expect(asked('/confirm')).toHaveLength(2);
    expect(asked('/confirm')[1]![1].body).toEqual({ token: SECRET });
  });

  it('never says a payment failed when the answer is lost', async () => {
    m.post.mockImplementation(async (p: string) => {
      if (p.endsWith('/open')) return PAY;
      throw new Error('offline');
    });
    m.checkout.mockImplementation(async (_p, _s, _c, h) => h.onConcluded());
    show(`/pay/green-valley#${SECRET}`);
    fireEvent.click(await screen.findByRole('button', { name: /^Pay/ }));
    expect(await screen.findByText(/Don’t pay again/)).toBeTruthy();
  });

  it('says what to do with a used link', async () => {
    m.post.mockRejectedValue(new Error('This payment link was already used'));
    show(`/pay/green-valley#${SECRET}`);
    expect(await screen.findByText('This link can’t be used')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('the Pay dialog', () => {
  const option = (dueId: string, paise: number, dueNow: boolean) => ({
    dueId,
    installments: [dueId],
    dueNow,
    duesPaise: paise,
    feePaise: 0,
    totalPaise: paise,
  });
  const ui = (open = true) => (
    <PayOnlineDialog
      open={open}
      onClose={() => undefined}
      studentId="s1"
      firstName="Ira"
      yearId="y1"
      online={
        {
          provider: 'phonepe',
          feeRule: null,
          options: [option('Q1', 600_000, true), option('Q2', 900_000, false)],
        } as never
      }
    />
  );
  const keys = () => m.start.mock.calls.map(([v]) => v.body.idempotencyKey);

  it('in the app: opens the browser, not a gateway, and shows the receipt when paid', async () => {
    const opened: string[] = [];
    m.browser = async (u) => void opened.push(u);
    const { rerender } = render(ui());
    press(/^Pay ₹/);
    expect(await screen.findByText('Pay in the browser, then come back here.')).toBeTruthy();
    expect(m.start.mock.calls[0]![0].body.browser).toBe(true);
    expect(opened[0]).toMatch(new RegExp(`/pay/green-valley\\?lang=en#${SECRET}$`));
    expect(m.checkout).not.toHaveBeenCalled();

    // Coming back asks the gateway at once; a failed try there isn't the end.
    m.confirm.mockClear();
    // The dialog starts listening just after the text shows, later on a busy machine.
    await waitFor(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      expect(m.confirm).toHaveBeenCalledTimes(1);
    });
    m.order = { id: 'o1', status: 'failed', receipt: null, failureReason: 'Declined' };
    rerender(ui());
    expect(screen.getByText('Pay in the browser, then come back here.')).toBeTruthy();

    // Closed and opened again, or the page opened again: still the same payment.
    rerender(ui(false));
    rerender(ui());
    press('Open the payment page again');
    await waitFor(() => expect(m.start).toHaveBeenCalledTimes(2));
    expect(keys()[1]).toBe(keys()[0]);

    m.order = {
      id: 'o1',
      status: 'paid',
      receipt: { paymentId: 'p1', receiptNo: 'R-7' },
      failureReason: null,
    };
    await waitFor(() => {
      rerender(ui());
      expect(screen.getByText('Receipt R-7 is ready.')).toBeTruthy();
    });
  });

  it('on the website: the gateway opens here; another amount is another payment', async () => {
    m.checkout.mockImplementation(async (_p, _s, _c, h) => h.onDismiss());
    render(ui());
    press(/^Pay ₹/);
    await waitFor(() => expect(m.checkout).toHaveBeenCalledTimes(1));
    expect(m.start.mock.calls[0]![0].body.browser).toBeUndefined();
    fireEvent.click(await screen.findByRole('radio', { name: /Q2/ }));
    press(/^Pay ₹/);
    await waitFor(() => expect(m.start).toHaveBeenCalledTimes(2));
    expect(keys()[1]).not.toBe(keys()[0]);
  });
});
