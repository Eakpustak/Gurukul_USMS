// @vitest-environment jsdom
import { ThemeProvider } from '@usms/ui';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
import { POLICY_UPDATED, PRIVACY_CONTACT, PrivacyPolicyPage } from './PrivacyPolicyPage';

afterEach(cleanup);

const show = () =>
  render(
    <ThemeProvider>
      <PrivacyPolicyPage />
    </ThemeProvider>,
  );

it('says what is kept, who handles it, how long, the rights, and who to ask', () => {
  show();
  expect(screen.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeTruthy();
  for (const part of [
    'Who we are',
    'What is kept, and why',
    'What we never do',
    'Who else handles it',
    'How long it is kept',
    'Your choices and rights',
    'Keeping it safe',
    'Questions and complaints',
  ])
    expect(screen.getByRole('heading', { level: 2, name: part })).toBeTruthy();
  expect(screen.getByText(new RegExp(POLICY_UPDATED))).toBeTruthy();
});

it('links to deleting an account and to the contact address', () => {
  show();
  expect(screen.getByRole('link', { name: 'Delete your account' }).getAttribute('href')).toBe(
    '/delete-account',
  );
  expect(screen.getByRole('link', { name: PRIVACY_CONTACT }).getAttribute('href')).toBe(
    `mailto:${PRIVACY_CONTACT}`,
  );
});
