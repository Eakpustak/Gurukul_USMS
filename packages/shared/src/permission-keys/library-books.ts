/** Permission keys of library-books, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Library books: the physical library (docs/modules/library-books.md). */
export const LIBRARY_BOOKS_PERMISSIONS = {
  /** Search the catalogue and see copies (all staff). */
  catalogRead: 'library-books:catalog:read',
  /** Add and change books and copies, withdraw copies (librarian, principal). */
  catalogManage: 'library-books:catalog:manage',
  /** See who has which book, the overdue list (librarian, principal, office). */
  loanRead: 'library-books:loan:read',
  /** Issue, take back and renew books (librarian, principal). */
  loanManage: 'library-books:loan:manage',
  /** Loan rules: books at once and loan days per borrower type (principal). */
  settingsManage: 'library-books:settings:manage',
  /** Waive a late fine at return, with a reason (librarian, principal; §13 (2)). */
  fineWaive: 'library-books:fine:waive',
  /** Waive the charge for a lost or damaged copy (principal; §13 (3)). */
  chargeWaive: 'library-books:charge:waive',
  /** A parent's view of their child's books out (own-children, slice 5). */
  childRead: 'library-books:child:read',
} as const;
