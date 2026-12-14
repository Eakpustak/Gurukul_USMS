import type { LibraryCopy, LibraryCopySource, LibraryCopyStatus } from '@usms/shared';
import type { libraryBooksRepo } from '../repo/library-books.repo.js';

type CopyRow = NonNullable<Awaited<ReturnType<typeof libraryBooksRepo.copy>>>;
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** A copy as the API shows it, with who has it now (or null). */
export const copyView = (c: CopyRow, loan: LibraryCopy['loan']): LibraryCopy => ({
  id: c.id,
  titleId: c.titleId,
  accessionNo: c.accessionNo,
  shelf: c.shelf,
  pricePaise: c.pricePaise,
  acquiredOn: ymd(c.acquiredOn),
  source: c.source as LibraryCopySource,
  sourceName: c.sourceName,
  billNo: c.billNo,
  status: c.status as LibraryCopyStatus,
  withdrawnOn: ymd(c.withdrawnOn),
  withdrawnReason: c.withdrawnReason,
  loan,
});
