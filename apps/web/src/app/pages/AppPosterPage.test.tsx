import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  storeUrl: null as string | null,
  languages: [] as string[],
  drawn: [] as string[],
}));
vi.mock('qrcode', () => ({
  default: {
    toDataURL: async (text: string) => {
      m.drawn.push(text);
      return 'data:image/png;base64,AAAA';
    },
  },
}));
vi.mock('../../lib/bootstrap', () => ({
  useBootstrap: () => ({
    data: {
      settings: {
        school: { name: 'Green Valley', code: 'green-valley' },
        parentLanguages: m.languages,
      },
    },
  }),
}));
vi.mock('../../lib/api', () => ({
  unwrap: (p: Promise<unknown>) => p,
  api: { GET: async () => ({ storeUrl: m.storeUrl }) },
}));
vi.mock('../../lib/SchoolLogo', () => ({ SchoolLogo: () => null }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
}));
import { schoolCode } from '../native/school';
import { AppPosterPage } from './AppPosterPage';

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AppPosterPage />
    </QueryClientProvider>,
  );
afterEach(cleanup);
beforeEach(() => {
  m.storeUrl = null;
  m.languages = [];
  m.drawn = [];
});

it('draws what the app accepts: the school code, not an address', async () => {
  show();
  expect(await screen.findByText('green-valley')).toBeTruthy();
  expect(m.drawn).toEqual(['green-valley']);
  expect(schoolCode(m.drawn[0]!)).toBe('green-valley');
  expect(screen.getByText(/isn’t on Google Play yet/)).toBeTruthy();
});

it('adds the Google Play link once there is one, and the school’s languages', async () => {
  m.storeUrl = 'https://play.google.com/store/apps/details?id=com.eakpustak.gurukul';
  m.languages = ['hi'];
  show();
  expect(await screen.findByAltText('QR code for the app on Google Play')).toBeTruthy();
  expect(screen.queryByText(/isn’t on Google Play yet/)).toBeNull();
  expect(screen.getByText('हमारा स्कूल आपके फ़ोन पर')).toBeTruthy();
  expect(screen.queryByText(/ଆମ ସ୍କୁଲ/)).toBeNull();
});
