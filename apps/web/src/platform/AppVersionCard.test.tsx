import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ android: null as object | null, save: vi.fn() }));
vi.mock('./api', () => ({
  useAppVersion: () => ({ isPending: false, isError: false, data: { android: m.android } }),
  useSaveAppVersion: () => ({ mutate: m.save, isPending: false }),
}));
import { AppVersionCard } from './AppVersionCard';

const LINK = 'https://play.google.com/store/apps/details?id=com.eakpustak.gurukul';
const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

afterEach(cleanup);
beforeEach(() => {
  m.save.mockClear();
  m.android = {
    latest: '1.1.0',
    minimum: '1.0.0',
    storeUrl: LINK,
    updatedAt: '2026-12-19T10:00:00Z',
  };
});

it('a new version is saved straight away', () => {
  render(<AppVersionCard />);
  press('Edit');
  type(/Newest version/, '1.2.0');
  press('Save');
  expect(m.save.mock.calls[0]![0]).toEqual({ latest: '1.2.0', minimum: '1.0.0', storeUrl: LINK });
});

it('stopping older apps is asked once more', () => {
  render(<AppVersionCard />);
  press('Edit');
  type(/Oldest allowed/, '1.1.0');
  press('Save');
  expect(m.save).not.toHaveBeenCalled();
  expect(screen.getByText('Stop apps older than 1.1.0?')).toBeTruthy();
  press('Stop older apps');
  expect(m.save.mock.calls[0]![0]).toMatchObject({ minimum: '1.1.0' });
});

it('refuses what would lock everyone out, and half versions', () => {
  m.android = null;
  render(<AppVersionCard />);
  expect(screen.getByText(/Nobody is asked to update/)).toBeTruthy();
  press('Set up');
  type(/Newest version/, '1.0');
  type(/Oldest allowed/, '2.0.0');
  press('Save');
  expect(screen.getByText('Three numbers, like 1.4.0')).toBeTruthy();
  type(/Newest version/, '1.0.0');
  press('Save');
  expect(screen.getByText('Can’t be newer than the latest version')).toBeTruthy();
  expect(m.save).not.toHaveBeenCalled();
});
