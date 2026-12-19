import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  issue: vi.fn(),
  isbn: vi.fn(),
  camera: undefined as undefined | (() => Promise<string | null>),
  lookup: undefined as undefined | object[],
  asked: [] as unknown[],
  logo: null as string | null,
}));
vi.mock('./api', () => ({
  isbnCopies: m.isbn,
  useBorrower: () => ({
    data: { kind: 'student', name: 'Ira', detail: 'Class 2 A', limit: 2, days: 14, loans: [] },
  }),
  useFindBorrowers: () => ({}),
  useCodeLookup: (code: unknown) => {
    m.asked.push(code);
    return { data: code ? m.lookup : undefined };
  },
  useLoanActions: () => ({
    issue: { mutate: m.issue },
    renew: {},
    giveBack: {},
  }),
}));
vi.mock('../../lib/documents', () => ({ barcodeCamera: () => m.camera, printPage: () => {} }));
vi.mock('../../lib/bootstrap', () => ({ useCan: () => true, useBootstrap: () => ({}) }));
vi.mock('@tanstack/react-query', async (real) => ({
  ...(await real<object>()),
  useQuery: () => ({ data: { url: m.logo } }),
}));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => undefined,
  useSearch: () => ({ kind: 'student', id: 's1' }),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
}));
import { Letterhead } from '../../lib/SchoolLogo';
import DeskPage from './routes/DeskPage';
import { sheetsOf } from './routes/LabelsPage';

const ISBN = '9789390166268';
const copy = (accessionNo: number, borrower?: string) => ({
  copy: { id: `c${accessionNo}`, accessionNo, status: borrower ? 'issued' : 'available' },
  book: { id: 'b', title: 'The Psychology of Money' },
  loan: borrower
    ? {
        id: `l${accessionNo}`,
        copy: { accessionNo },
        book: { title: 'The Psychology of Money' },
        borrower: { name: borrower },
        dueOn: '2026-12-30',
      }
    : null,
});
/** A scanner types the code and presses Enter. */
const scan = (label: string | RegExp, code: string) => {
  const box = screen.getByLabelText(label);
  fireEvent.change(box, { target: { value: code } });
  fireEvent.submit(box.closest('form')!);
};
const issued = () => m.issue.mock.calls.map(([v]) => v.accessionNo);

beforeEach(() => {
  vi.clearAllMocks();
  m.camera = undefined;
  m.lookup = undefined;
  m.asked = [];
  m.logo = null;
});
afterEach(cleanup);

describe('the issue desk', () => {
  it('our label issues that copy; a wrong code issues nothing', () => {
    render(<DeskPage />);
    scan('Issue a book', '1042');
    expect(issued()).toEqual([1042]);
    scan('Issue a book', '9789390166267');
    expect(issued()).toEqual([1042]);
    expect(screen.getByRole('alert').textContent).toContain('Scan the book');
  });

  it('the book’s own barcode: the only copy goes out at once', async () => {
    m.isbn.mockResolvedValue([copy(7)]);
    render(<DeskPage />);
    scan('Issue a book', ISBN);
    await waitFor(() => expect(issued()).toEqual([7]));
  });

  it('with several copies it asks, even when only one is on the shelf', async () => {
    m.isbn.mockResolvedValue([copy(7, 'Om'), copy(8)]);
    render(<DeskPage />);
    scan('Issue a book', ISBN);
    expect(await screen.findByText(/Which copy is it/)).toBeTruthy();
    expect(issued()).toEqual([]);
    expect(screen.queryByRole('button', { name: '7' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '8' }));
    expect(issued()).toEqual([8]);
  });

  it('a returned book scanned by its own barcode lists who has each copy', () => {
    m.lookup = [copy(7, 'Om'), copy(8), copy(9, 'Asha')];
    render(<DeskPage />);
    scan(/returned book/, ISBN);
    expect(m.asked.at(-1)).toEqual({ isbn: ISBN });
    expect(screen.getByText(/^Om/)).toBeTruthy();
    expect(screen.getByText(/^Asha/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Return / })).toHaveLength(2);
  });

  it('in the app the camera reads it too', async () => {
    m.camera = async () => '1042';
    render(<DeskPage />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Scan with the camera' })[0]!);
    await waitFor(() => expect(issued()).toEqual([1042]));
  });
});

it('label sheets start at the first unused sticker', () => {
  expect(sheetsOf([1, 2, 3], 3, 2)).toEqual([
    [null, null, 1],
    [2, 3],
  ]);
  expect(sheetsOf([], 3, 0)).toEqual([]);
});

it('the logo stands left of the school’s name, which stays in the middle (issue #59)', () => {
  m.logo = '/logo.png';
  const { container, rerender } = render(<Letterhead>Green Valley</Letterhead>);
  const [logo, name, space] = [...container.querySelector('header')!.children];
  expect(logo!.tagName).toBe('IMG');
  expect(name!.textContent).toBe('Green Valley');
  expect(space!.className).toContain('size-16');
  m.logo = null;
  rerender(<Letterhead>Green Valley</Letterhead>);
  expect(container.querySelector('header')!.children).toHaveLength(1);
});
