# Module: `library-books` — Library books

- **Status:** Slice 1 done (catalogue)
- **Phase:** 7 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** campus
- **Depends on:** `students`, `staff`, `academics`, `core.settings`, `core.rbac` · **Optional with:** `fees` (fines and lost books, slices 3–4)

## 1. Purpose

The school's physical library: every book in a catalogue, every copy with its accession number, then issuing and taking back books, late fines and lost books. Kept by a **Librarian**. It is separate from `library` (digital notes, worksheets and links), so a school can use either or both.

## 2. Users & stories

- As the **librarian**, I want to enter each book once with its copies, each copy numbered like the accession register, so I can find any copy and know what we have.
- As the **librarian**, I want old stock to keep the numbers already written in the books.
- As a **teacher or the office**, I want to search the catalogue to see whether a book is in the library and on the shelf.
- As the **principal**, I want weeded or damaged books withdrawn with a reason, never deleted, so the stock register stays complete.

## 3. Scope

**In (slice 1, catalogue):**

- **Books (titles):** title, author(s), publisher, edition, year, ISBN (10 or 13 digits, check digit verified, one book per ISBN), language, subject (free text), call number, notes.
- **Copies:** accession number (whole number 1–9,999,999, unique in the school), shelf, price of one copy (paise; charged if lost, §13 (3)), date acquired, source (bought / donated / other) with the shop or donor and the bill number, status.
- Adding a book adds its first copies (1–50 at once) with **consecutive accession numbers** starting at the next free one (one more than the highest used) or at a number the librarian types, for old stock. Numbers already used are refused with the list. More copies can be added later.
- **Withdraw** a copy on the shelf with a reason (weeded, damaged beyond use, old syllabus); it stays in the register. **Put back in stock** undoes a withdrawal made by mistake. Nothing is ever deleted.
- **Search** by title, author, subject, call number, ISBN or accession number. Totals: books, copies in stock, on the shelf.
- New role **Librarian** (`librarian`): the catalogue, students and classes to read, notices, events, the calendar and their own leave.

**Next slices:** (2) loan rules per borrower type and the issue desk: issue to a student or staff member by accession number, due date, return, renew, limits, overdue list; (3) late fines raised on the student's fee ledger, waivers; (4) lost or damaged copies charged at their price, waivers; (5) parents see borrowed books and due dates, reminders; book import through Data tools.

**Out (for now):** barcode label printing, reservations / holds, inter-library loans, periodicals subscriptions.

## 4. Screens

| Screen                           | Role(s)                                       | Notes                                                                                                           |
| -------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Library books (`/library-books`) | librarian, principal, office, teachers (read) | Totals, search as you type, books with "on the shelf of copies", pages of 25; Add a book (librarian, principal) |
| Add a book (dialog)              | librarian, principal                          | Book details, then copies: how many, first accession no. (next free shown), shelf, price, acquired, source      |
| Book (`/library-books/:id`)      | librarian, principal, office, teachers (read) | Details; copies with accession no., status, shelf, price, acquired / source; change, withdraw, put back         |

## 5. Data

`lbk_titles`: `title` (1–200), `authors`, `publisher`, `edition`, `year` (≥ 1800), `isbn` (normalised `^\d{9}[\dX]$` or 13 digits, unique per school when set), `language`, `subject`, `call_number`, `notes`, `created_by`, `updated_by`, timestamps. Index (school, title).

`lbk_copies`: `title_id` → lbk_titles, `accession_no` (1–9,999,999, unique per school), `shelf`, `price_paise` (≥ 0), `acquired_on`, `source` (`purchase` | `donation` | `other`), `source_name`, `bill_no`, `status` (`available` | `issued` | `lost` | `withdrawn`), `withdrawn_on` + `withdrawn_reason` (3–200; set exactly when withdrawn), `created_by`, `updated_by`, timestamps.

Both: school_id + RLS, `DELETE` revoked. Accession numbers are given out under a per-school advisory lock.

## 6. API

| Endpoint                                              | Permission                     | Notes                                                                                                                                                                                                  |
| ----------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/library-books/titles?q=&page=&pageSize=` | `library-books:catalog:read`   | `{ data[], total, page, pageSize, totals: { titles, copies, available }, nextAccessionNo, canManage }`; title order                                                                                    |
| `POST /api/v1/library-books/titles`                   | `library-books:catalog:manage` | Book + `copies: { count, firstAccessionNo?, shelf, pricePaise, acquiredOn, source, sourceName, billNo }`. 201 with the book. 409 `isbn_taken` (with `titleId`), 409 `accession_taken` (with `taken[]`) |
| `GET /api/v1/library-books/titles/:id`                | `library-books:catalog:read`   | The book with `copyList[]` in accession order and `canManage`                                                                                                                                          |
| `PUT /api/v1/library-books/titles/:id`                | `library-books:catalog:manage` | Whole book details; audited with the changed fields                                                                                                                                                    |
| `POST /api/v1/library-books/titles/:id/copies`        | `library-books:catalog:manage` | More copies (same body as `copies` above). 201                                                                                                                                                         |
| `PUT /api/v1/library-books/copies/:id`                | `library-books:catalog:manage` | Shelf, price, acquired, source, shop / donor, bill no.                                                                                                                                                 |
| `POST /api/v1/library-books/copies/:id/withdraw`      | `library-books:catalog:manage` | `{ reason }` (3–200); only a copy on the shelf (409 otherwise)                                                                                                                                         |
| `POST /api/v1/library-books/copies/:id/reinstate`     | `library-books:catalog:manage` | Withdrawn → on the shelf                                                                                                                                                                               |

## 7. Permissions

| Permission                     | Meaning                                          | Default roles                                |
| ------------------------------ | ------------------------------------------------ | -------------------------------------------- |
| `library-books:catalog:read`   | Search the catalogue and see copies              | Librarian, principal, office, teachers (all) |
| `library-books:catalog:manage` | Add and change books and copies, withdraw copies | Librarian, principal                         |

## 8. Events

**Publishes:** none. **Subscribes:** none. **Public API:** none yet.

## 9. Flags & settings

| Flag/Setting | Default | Meaning                                       |
| ------------ | ------- | --------------------------------------------- |
| module       | off     | The school turns Library books on in Modules. |

Loan rules (books at once and loan days per borrower type, fine per day and cap) arrive with slices 2–3.

## 10. Jobs / integrations

None yet.

## 11. Dashboard widgets & ⌘K commands

⌘K: **Library books**, **Add a library book**.

## 12. Acceptance criteria

- [x] The librarian adds a book with 3 copies numbered 1–3; old stock keeps its own numbers (1001, 1002); a range touching used numbers is refused with the list; the next free number follows the highest.
- [x] A wrong ISBN check digit is refused; a second book with the same ISBN is refused and points to the first.
- [x] Search finds by title, author, ISBN and accession number; totals count copies in stock and on the shelf.
- [x] Copies are changed, withdrawn only with a reason, put back by mistake; nothing is deleted; every change is audited.
- [x] Only the librarian and principal change the catalogue; the office and teachers search it; parents can't see it.
- [x] Toggle contract: off → `403 MODULE_DISABLED`.

## 13. Rules decided (product owner, 2026-12-14)

1. **Borrowers:** students and staff borrow. The school sets how many books at once and for how many days per borrower type (for example students 2 books for 14 days, staff 5 for 30). A new **Librarian** role issues and takes back books.
2. **Late returns:** a fine per day late that the school sets (with a cap, or none). On return the fine is raised as a one-off due on the student's fee ledger and paid at the fee counter. The librarian can waive it with a reason. Staff are never fined.
3. **Lost or damaged books:** the librarian marks the copy lost or damaged; the copy's recorded price (or an amount the school sets when there is none) is raised as a one-off fees due; the principal can waive it. The copy leaves the stock.

Chosen with slice 1 (2026-12-14):

4. The physical library is its own module, `library-books`, apart from `library` (digital material), so a school can turn on either.
5. Accession numbers are whole numbers, unique in the school, never reused; new copies take the next free number after the highest, or the librarian types the first one for old stock (consecutive after it).
6. Copies are never deleted: withdrawn with a reason (and put back if that was a mistake). Books are never deleted either; a book entered by mistake has its copies withdrawn.
7. One catalogue entry per ISBN; books without an ISBN (old or local) are fine.
8. The office and teachers can search the catalogue; changing it is for the librarian and principal.

## 14. Changelog

- 0.1.0 — slice 1: catalogue of books and copies with accession numbers, withdraw / put back, search, Librarian role.
