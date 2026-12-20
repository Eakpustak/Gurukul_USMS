# Module: `library-books` — Library books

- **Status:** Slices 1–5 done (catalogue, issue desk, late fines, lost books, parents and import)
- **Phase:** 7 · **Owner:** EakPustak · **Version:** 0.7.0
- **Group:** campus
- **Depends on:** `students`, `staff`, `academics`, `core.settings`, `core.rbac`, `core.notifications` · **Optional with:** `fees` (fines and lost books, slices 3–4)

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

**In (slice 2, loan rules and the issue desk):**

- **Loan rules** the principal sets (`library-books:settings:manage`): books at once and loan days for students (default 2 books, 14 days) and staff (5, 30), and renewals per book (default 1, 0 = none). Everyone with the catalogue can read them.
- **Issue desk** (librarian, principal): find a student or staff member by name, admission number or employee code; their card shows books out, the limit and anything blocking a new loan; type the **accession number** to issue. The due date is the loan days after today, moved to the next day the school is open when it falls on a holiday or weekly off.
- A loan is refused when the borrower has reached the limit, has an **overdue book**, or has left; and when the copy is out (the message names who has it), lost or withdrawn.
- **Return** today from the borrower's card, the lists, or by typing the accession number under **Book returned?**; the days late are shown (the fine comes with slice 3). **Renew** from today while the book isn't overdue and renewals are left.
- **Books out**: all out (due first), **overdue**, and returned lately. The book page shows who has each issued copy and when it's due, to those who may see loans (librarian, principal, office).

**In (slice 3, late fines):**

- Loan rules gain the **late fine a day** (default ₹1; 0 = no fines) and a **fine cap** for copies with no price. A student's fine is every calendar day late × the rate, capped at the copy's price (or the cap).
- The fine shows while the book is out ("fine so far") on the desk and the lists. On **Return**, a late student's fine goes on their fee ledger as a one-off due **Library late fine** (due today, never fined itself, paid at the fee counter; credit pays it at once). The librarian or principal can **waive** it with a reason instead. Staff are never fined.

**In (slice 4, lost and damaged copies):**

- **Lost / damaged** on a book out: lost (won't come back, the copy becomes _lost_) or came back damaged beyond use (the copy is withdrawn "Returned damaged beyond use"). The loan closes. A student is charged the copy's price, or the school's **lost book amount** when the copy has none, as a one-off due **Library book lost / damaged**; only the principal can waive it, with a reason. Staff are recorded, not charged. A copy with no price and no school amount is refused until a price is added.
- A lost copy that turns up is **put back in stock**; its charge stays on the ledger (reduce it through Fees if the school wishes).

**In (slice 5, parents, reminders and old stock):**

- **Parent card** "Library books" (`library-books:child:read`, own children): books out with the return-by date, days late and fine so far; returned in the last 60 days with any fine. Hidden when the child has never borrowed.
- **Overdue reminders** in the app, daily at 09:00: to a student's parents (or the staff member) on the first day late and then every 7 days while the book is out.
- **Import** an old accession register through Data tools (one row per copy: accession no., title, author, publisher, year, ISBN, subject, call no., shelf, price). Rows with the same ISBN, or the same title and author, become copies of one book, added to a book already in the catalogue when it matches. Blank accession numbers get the next free ones; taken numbers are skipped or refused. The librarian has Data tools import.

**Out (for now):** reservations / holds, inter-library loans, periodicals subscriptions.

## 4. Screens

| Screen                                         | Role(s)                                           | Notes                                                                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Library books (`/library-books`)               | librarian, principal, office, teachers (read)     | Totals, search as you type, books with "on the shelf of copies", pages of 25; Add a book (librarian, principal)                                           |
| Add a book (dialog)                            | librarian, principal                              | Book details, then copies: how many, first accession no. (next free shown), shelf, price, acquired, source                                                |
| Book (`/library-books/:id`)                    | librarian, principal, office, teachers (read)     | Details; copies with accession no., status (with borrower and due date for loan readers), shelf, price, acquired / source; change, withdraw, put back     |
| Loan rules (dialog)                            | all with the catalogue (read); principal (change) | Students and staff: books at once and days; renewals per book                                                                                             |
| Issue desk (`/library-books/desk`)             | librarian, principal                              | Find the borrower → card (books out with Return / Renew, returned lately, limit, what blocks) and Issue by accession no.; Book returned? by accession no. |
| Books out (`/library-books/loans`)             | librarian, principal, office                      | All out (due first) / Overdue / Returned with counts (lost, damaged, fines charged or waived); Return / Renew / Lost for the librarian                    |
| Return a late book (dialog)                    | librarian, principal                              | The fine, Return and charge, or Waive with a reason                                                                                                       |
| Lost / damaged (dialog)                        | librarian, principal                              | Lost or damaged; the charge; Waive (principal)                                                                                                            |
| Import library books (`/library-books/import`) | librarian, principal                              | Data tools import of the accession register                                                                                                               |
| Parent card "Library books"                    | parents                                           | Books out with due date, days late, fine so far; returned recently                                                                                        |

## 5. Data

`lbk_titles`: `title` (1–200), `authors`, `publisher`, `edition`, `year` (≥ 1800), `isbn` (normalised `^\d{9}[\dX]$` or 13 digits, unique per school when set), `language`, `subject`, `call_number`, `notes`, `cover_file_id` (a core.files image, no FK), `created_by`, `updated_by`, timestamps. Index (school, title).

`lbk_copies`: `title_id` → lbk_titles, `accession_no` (1–9,999,999, unique per school), `shelf`, `price_paise` (≥ 0), `acquired_on`, `source` (`purchase` | `donation` | `other`), `source_name`, `bill_no`, `status` (`available` | `issued` | `lost` | `withdrawn`), `withdrawn_on` + `withdrawn_reason` (3–200; set exactly when withdrawn), `created_by`, `updated_by`, timestamps.

`lbk_settings` (slice 2, one row per school; none = defaults): `student_books` 1–10, `student_days` 1–60, `staff_books` 1–20, `staff_days` 1–120, `max_renewals` 0–5, `fine_per_day_paise` 0–100000 (default 100), `fine_cap_paise` and `lost_amount_paise` (null or 1–10,000,000) (slices 3–4), `updated_by`.

`lbk_loans` (slice 2): `copy_id` → lbk_copies, `borrower_kind` (`student` | `staff`) with exactly the matching `student_id` or `staff_id` (no FK), `issued_on`, `due_on` (≥ issued), `returned_on` (null while out), `renewals`, `issued_by`, `returned_by`, timestamps. One open loan per copy (partial unique); the copy's status moves to `issued` and back in the same transaction. Slices 3–4: `outcome` (`returned` | `lost` | `damaged`, set exactly when closed), `fine_paise` (0 for staff), `fine_waived_reason` / `fine_waived_by`, `fine_due_id`, `charge_paise` (only when lost / damaged), `charge_waived_reason` / `charge_waived_by`, `charge_due_id` (fees_dues ids, no FK; a waived fine or charge has none).

All: school_id + RLS, `DELETE` revoked. Accession numbers are given out under a per-school advisory lock.

## 6. API

| Endpoint                                                 | Permission                                                     | Notes                                                                                                                                                                                                  |
| -------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/library-books/titles?q=&page=&pageSize=`    | `library-books:catalog:read`                                   | `{ data[], total, page, pageSize, totals: { titles, copies, available }, nextAccessionNo, canManage }`; title order                                                                                    |
| `POST /api/v1/library-books/titles`                      | `library-books:catalog:manage`                                 | Book + `copies: { count, firstAccessionNo?, shelf, pricePaise, acquiredOn, source, sourceName, billNo }`. 201 with the book. 409 `isbn_taken` (with `titleId`), 409 `accession_taken` (with `taken[]`) |
| `GET /api/v1/library-books/titles/:id`                   | `library-books:catalog:read`                                   | The book with `copyList[]` in accession order and `canManage`                                                                                                                                          |
| `PUT /api/v1/library-books/titles/:id`                   | `library-books:catalog:manage`                                 | Whole book details; audited with the changed fields                                                                                                                                                    |
| `GET /api/v1/library-books/book-info/:isbn`              | `library-books:catalog:manage`                                 | Open Library: `{ status: found \| not_found \| unavailable, title, authors, publisher, year, cover, existing }`; saves nothing                                                                         |
| `PUT` · `DELETE /api/v1/library-books/titles/:id/cover`  | `library-books:catalog:manage`                                 | `{ fileName, file }` base64 JPG / PNG / WebP ≤ 2 MB. Answers the book; `coverUrl` is a 5-minute signed link                                                                                            |
| `POST /api/v1/library-books/titles/:id/copies`           | `library-books:catalog:manage`                                 | More copies (same body as `copies` above). 201                                                                                                                                                         |
| `PUT /api/v1/library-books/copies/:id`                   | `library-books:catalog:manage`                                 | Shelf, price, acquired, source, shop / donor, bill no.                                                                                                                                                 |
| `POST /api/v1/library-books/copies/:id/withdraw`         | `library-books:catalog:manage`                                 | `{ reason }` (3–200); only a copy on the shelf (409 otherwise)                                                                                                                                         |
| `POST /api/v1/library-books/copies/:id/reinstate`        | `library-books:catalog:manage`                                 | Withdrawn → on the shelf                                                                                                                                                                               |
| `GET /api/v1/library-books/settings` · `PUT`             | `library-books:catalog:read` · `library-books:settings:manage` | Loan rules with `canManage`                                                                                                                                                                            |
| `GET /api/v1/library-books/borrowers?q=`                 | `library-books:loan:read`                                      | Students (up to 8) then staff (up to 5) by name, admission no. or employee code                                                                                                                        |
| `GET /api/v1/library-books/borrowers/:kind/:id`          | `library-books:loan:read`                                      | `{ name, detail, active, limit, days, loans[] (out, then last 10 returned), blocked }`                                                                                                                 |
| `GET /api/v1/library-books/copies/by-accession/:no`      | `library-books:loan:read`                                      | `{ copy, book, loan }`                                                                                                                                                                                 |
| `GET /api/v1/library-books/copies/by-isbn/:isbn`         | `library-books:loan:read`                                      | `{ data: [{ copy, book, loan }] }`, every copy in stock; 404 when there is none                                                                                                                        |
| `GET /api/v1/library-books/copies/labels`                | `library-books:catalog:manage`                                 | `?from&to&titleId&noIsbn=1` → `{ data: [{ accessionNo, title }], more }`, 500 at most                                                                                                                  |
| `GET /api/v1/library-books/loans?view=`                  | `library-books:loan:read`                                      | `out` (due first) · `overdue` · `returned` (latest first); paged; `counts: { out, overdue }`                                                                                                           |
| `POST /api/v1/library-books/loans`                       | `library-books:loan:manage`                                    | `{ borrower: { kind, id }, accessionNo }` → 201; 409 `blocked` (limit, overdue, left), `issued` (names the borrower), `lost` / `withdrawn`; 404 unknown number                                         |
| `POST /api/v1/library-books/loans/:id/return` · `/renew` | `library-books:loan:manage`                                    | Return today, body `{ waiveFine? }` (needs `fine:waive`; the fine goes on the ledger otherwise; 409 `returned`); renew from today (409 `overdue`, `renewals`)                                          |
| `POST /api/v1/library-books/loans/:id/lost`              | `library-books:loan:manage`                                    | `{ kind: lost \| damaged, waiveCharge? }` (waiving needs `charge:waive`); 409 `no_price`                                                                                                               |
| `GET /api/v1/library-books/children/:studentId`          | `library-books:child:read` (own children)                      | `{ out[], recent[], finePerDayPaise }`                                                                                                                                                                 |
| Data tools entity `library_books`                        | `library-books:catalog:manage` + data-tools import             | One row per copy; template `library-books-v1`                                                                                                                                                          |

## 7. Permissions

| Permission                      | Meaning                                          | Default roles                                |
| ------------------------------- | ------------------------------------------------ | -------------------------------------------- |
| `library-books:catalog:read`    | Search the catalogue and see copies              | Librarian, principal, office, teachers (all) |
| `library-books:catalog:manage`  | Add and change books and copies, withdraw copies | Librarian, principal                         |
| `library-books:loan:read`       | Who has which book, overdue list, find borrowers | Librarian, principal, office                 |
| `library-books:loan:manage`     | Issue, take back and renew                       | Librarian, principal                         |
| `library-books:settings:manage` | Change the loan rules                            | Principal                                    |
| `library-books:fine:waive`      | Waive a late fine at return                      | Librarian, principal                         |
| `library-books:charge:waive`    | Waive the charge for a lost or damaged book      | Principal                                    |
| `library-books:child:read`      | Parents: their child's library books             | Parent (own children)                        |

## 8. Events

**Publishes:** none. **Subscribes:** none. **Public API:** none. **Uses:** fees `raiseCharge` (one-off dues, only while Fees is on), students `isGuardianOf` / `parentLogins`, staff `staffUserIds`, core.notifications `notify`, Data tools import provider.

## 9. Flags & settings

| Flag/Setting | Default | Meaning                                       |
| ------------ | ------- | --------------------------------------------- |
| module       | off     | The school turns Library books on in Modules. |

Loan rules, the fine a day, its cap and the lost book amount are school settings in `lbk_settings`, changed by the principal. With Fees off, fines and charges are worked out and recorded on the loan but nothing goes on a ledger.

## 10. Jobs / integrations

`library-books.overdue`: daily at 09:00 IST (platform scheduler), in-app reminders for books 1, 8, 15 … days late; once per loan and day.

## 11. Dashboard widgets & ⌘K commands

⌘K: **Library books**, **Add a library book**, **Library issue desk**, **Overdue library books**.

## 12. Acceptance criteria

- [x] The librarian adds a book with 3 copies numbered 1–3; old stock keeps its own numbers (1001, 1002); a range touching used numbers is refused with the list; the next free number follows the highest.
- [x] A wrong ISBN check digit is refused; a second book with the same ISBN is refused and points to the first.
- [x] Search finds by title, author, ISBN and accession number; totals count copies in stock and on the shelf.
- [x] Copies are changed, withdrawn only with a reason, put back by mistake; nothing is deleted; every change is audited.
- [x] Only the librarian and principal change the catalogue; the office and teachers search it; parents can't see it.
- [x] Loan rules default to 2 books / 14 days for students, 5 / 30 for staff, 1 renewal; only the principal changes them.
- [x] A book is issued by accession number; its due date skips holidays; the same copy can't go out twice (the message names the borrower); limits, overdue books, leavers and withdrawn copies are refused.
- [x] Renewed once from today, then refused; an overdue book can't be renewed and blocks new loans; it shows on the overdue list and is returned with its days late; issue, renew and return are audited.
- [x] Who has a copy is shown to the librarian, principal and office, not to teachers.
- [x] 6 days late at ₹1 = ₹6 on the student's ledger as "Library late fine" in their class; 30 days late on a ₹15 copy charges ₹15; a waiver needs a reason and raises nothing; staff 9 days late pay nothing.
- [x] A lost ₹15 copy charges ₹15 and the copy is lost; found, it goes back in stock. A copy with no price needs the school amount; only the principal waives; damaged copies are withdrawn.
- [x] A parent sees their child's book 8 days late with ₹8 so far, not another child's; the overdue reminder goes once that day; after return it shows under returned with the fine.
- [x] An Excel register makes one book from two rows of the same title, adds a copy to an existing book with the next free number, skips a taken number and reports bad rows.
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

Chosen with slice 2 (2026-12-14), within (1):

9. Loan days count from the issue day; a due date on a day the school is closed (holiday or weekly off) moves to the next open day.
10. Renewals: as many as the school sets (default 1), each from today for the full loan days, only while the book isn't overdue.
11. A borrower with an overdue book can't borrow more until it is back; children and staff who have left can't borrow, and their books stay on the overdue list.
12. Days late are calendar days after the due date; how the fine counts them is decided with slice 3.
13. Who has a copy is for those who see loans (librarian, principal, office), not every teacher.

Decided 2026-12-14 for slices 3–5 (within (2)–(3)):

14. **Late fine ₹1 per calendar day** by default (school-set, 0 = none), **capped at the copy's price**, or at a school-set cap when the copy has no price (no cap when neither).
15. The fine is raised **on return** (one due per late book, due that day, never fined itself), in the student's class in the year they are in today; waived fines and charges are kept on the loan with the reason and who waived.
16. Lost or damaged: lost → the copy is _lost_ (can be put back if found, the charge stays); damaged → withdrawn. Only the principal waives a lost / damaged charge.
17. Parents see books out and those back in the last 60 days, with fines; reminders go in the app on the first day late and weekly after (SMS later with communication).
18. The import makes books from rows by ISBN, else title + author, and adds to existing books the same way; old copies come in with source _other_.

**Barcodes (issue #52), choices made while building 2026-12-19:**

19. A scan goes into the same box as a typed number: up to 7 digits is our accession number, 10 or 13 an ISBN. USB and Bluetooth scanners work as keyboards; the Android app can also use the camera.
20. **The book's own barcode names the book, not the copy.** With one copy in stock it is issued straight away. With more, the desk asks for the number written in the book, and never guesses. On return it lists who has each copy.
21. **Our labels** are Code 128 with the accession number, for any copy in stock, on A4 sticker sheets of 65 or 24. Printing can be limited to books without an ISBN, to a range of numbers or to one book.
22. An ISBN matches in both its lengths, because older title pages have 10 digits and barcodes 13.

**Camera and covers (issue #52), choices made while building 2026-12-20:**

23. **Scan** uses the computer's or phone's camera in the browser too (`@zxing/browser`, downloaded only on the first scan; needs https). The picture never leaves the device.
24. **An ISBN fills in the book** from Open Library (free, no key): title, author(s), publisher, year and cover, into empty boxes only, for the librarian to check. Our server asks and sends only the ISBN. If it doesn't know the book or doesn't answer, the librarian types as before.
25. **Covers** are kept in our own files, so browsers never load pictures from elsewhere. The librarian can upload, change or remove one, and **Find cover** looks for books added earlier. Not fetched in bulk for imported books.

## 14. Changelog

- 0.7.0 — camera scanning in the browser, book details and covers from the ISBN (issue #52).
- 0.6.0 — barcodes: scanning at the issue desk, labels to print (issue #52).
- 0.5.0 — slices 3–5: late fines on the fee ledger with waivers, lost / damaged copies charged at their price, parent card, overdue reminders, register import through Data tools.
- 0.2.0 — slice 2: loan rules, issue desk, returns, renewals, books out and overdue lists.
- 0.1.0 — slice 1: catalogue of books and copies with accession numbers, withdraw / put back, search, Librarian role.
