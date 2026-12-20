import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  issue: vi.fn(),
  isbn: vi.fn(),
  camera: undefined as undefined | (() => Promise<string | null>),
  lookup: undefined as undefined | object[],
  asked: [] as unknown[],
  logo: null as string | null,
  seen: '',
  add: vi.fn(),
  info: vi.fn(),
}));
vi.mock('./api', () => ({
  isbnCopies: m.isbn,
  bookInfo: m.info,
  useAddBook: () => ({ mutate: m.add }),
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
vi.mock('./CameraDialog', () => ({
  default: ({ onCode }: { onCode: (c: string) => void }) => (
    <button type="button" onClick={() => onCode(m.seen)}>
      Camera sees it
    </button>
  ),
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
import { AddBookDialog } from './BookDialogs';
import DeskPage from './routes/DeskPage';
import { sheetsOf } from './routes/LabelsPage';

const ISBN = '9789390166268';
const unknownBook = {
  status: 'not_found',
  title: null,
  authors: null,
  publisher: null,
  year: null,
  cover: null,
  existing: null,
};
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
  m.info.mockResolvedValue(unknownBook);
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

const cameraSees = async (code: string) => {
  m.seen = code;
  fireEvent.click(screen.getAllByRole('button', { name: 'Scan with the camera' })[0]!);
  fireEvent.click(await screen.findByText('Camera sees it'));
};

it('in a browser the desk scans with the computer’s camera', async () => {
  render(<DeskPage />);
  await cameraSees('1042');
  await waitFor(() => expect(issued()).toEqual([1042]));
});

it('adding a book: Scan fills the ISBN and saves nothing yet', async () => {
  render(<AddBookDialog nextAccessionNo={1} onClose={() => {}} onAdded={() => {}} />);
  const box = screen.getByLabelText<HTMLInputElement>('ISBN');
  await cameraSees('1042');
  expect(box.value).toBe('');
  await cameraSees(ISBN);
  expect(box.value).toBe(ISBN);
  expect(m.add).not.toHaveBeenCalled();
});

const addDialog = () =>
  render(<AddBookDialog nextAccessionNo={1} onClose={() => {}} onAdded={() => {}} />);
const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;

it('the ISBN fills empty boxes and the cover, never what was typed', async () => {
  m.info.mockResolvedValue({
    ...unknownBook,
    status: 'found',
    title: 'The Psychology Of Money',
    authors: 'Morgan Housel',
    year: 2020,
    cover: { fileName: 'c.jpg', mime: 'image/jpeg', file: 'QUJD' },
  });
  addDialog();
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'My title' } });
  fireEvent.change(screen.getByLabelText('ISBN'), { target: { value: ISBN } });
  await waitFor(() => expect(value('Author(s)')).toBe('Morgan Housel'));
  expect(value('Title')).toBe('My title');
  expect(value('Year')).toBe('2020');
  fireEvent.click(screen.getByRole('button', { name: 'Add book' }));
  expect(m.add.mock.calls[0]![0]).toMatchObject({
    title: 'My title',
    isbn: ISBN,
    cover: { fileName: 'c.jpg', file: 'QUJD' },
  });
});

it('a book the school has already is pointed to, not filled in', async () => {
  m.info.mockResolvedValue({
    ...unknownBook,
    status: 'found',
    title: 'X',
    existing: { id: 'b1', title: 'Our copy' },
  });
  addDialog();
  fireEvent.change(screen.getByLabelText('ISBN'), { target: { value: ISBN } });
  expect(await screen.findByText('Our copy')).toBeTruthy();
  expect(value('Title')).toBe('');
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
