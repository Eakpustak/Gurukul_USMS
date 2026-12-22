// @vitest-environment jsdom
import { ThemeProvider } from '@usms/ui';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
import { LEGAL_CONTACT } from './legal';
import { TERMS_UPDATED, TermsPage } from './TermsPage';

afterEach(cleanup);

const show = () =>
  render(
    <ThemeProvider>
      <TermsPage />
    </ThemeProvider>,
  );

it('covers the account, fair use, what people add, fees, ending and questions', () => {
  show();
  expect(screen.getByRole('heading', { level: 1, name: 'Terms of service' })).toBeTruthy();
  for (const part of [
    'Your account',
    'Using Gurukul fairly',
    'What you add',
    'The school’s records',
    'Paying fees',
    'Ending',
    'Questions',
  ])
    expect(screen.getByRole('heading', { level: 2, name: part })).toBeTruthy();
  expect(screen.getByText(new RegExp(TERMS_UPDATED))).toBeTruthy();
});

it('links to the privacy policy, deleting an account and the contact address', () => {
  show();
  expect(screen.getByRole('link', { name: 'privacy policy' }).getAttribute('href')).toBe(
    '/privacy-policy',
  );
  expect(screen.getByRole('link', { name: 'Delete your account' }).getAttribute('href')).toBe(
    '/delete-account',
  );
  expect(screen.getByRole('link', { name: LEGAL_CONTACT }).getAttribute('href')).toBe(
    `mailto:${LEGAL_CONTACT}`,
  );
});
