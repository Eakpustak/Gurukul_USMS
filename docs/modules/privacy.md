# Module: `privacy` — Privacy

- **Status:** Beta (off by default)
- **Phase:** 9 · **Version:** 0.1.0
- **Group:** tools
- **Depends on:** `students`, `academics`, `core.settings`, `core.rbac`, `core.notifications` · **Optional with:** `fees`

## 1. Purpose

The school tells parents what it does with a child's information, asks for consent to each extra use, and answers requests for a copy or erasure (DPDP Act 2023, `SECURITY.md §7`). It is an engineering answer, not legal advice: a lawyer reviews the wording and the retention rules before go-live.

## 4. Screens

| Screen                                | Role(s)           | Notes                                                                         |
| ------------------------------------- | ----------------- | ----------------------------------------------------------------------------- |
| Consents (`/privacy`)                 | Principal, office | A section's children, one column per purpose, who is still to answer          |
| Privacy notice (`/privacy/notice`)    | Principal, office | Current and earlier versions; the principal publishes; prints as a paper form |
| Requests (`/privacy/requests`)        | Principal, office | Office writes a request down; principal approves or declines                  |
| Data copy (`/privacy/requests/:id`)   | Principal         | Printable tables; each opening is logged                                      |
| Consents panel on the student profile | Principal, office | Answers, history, **Record a signed form**                                    |
| Privacy card in the parent app        | Parent            | Notice with yes / no for each purpose; can be changed at any time             |

## 5. Data

- `prv_notices`: one row per version (`version`, `body`, `purposes` as shown). The app can't change or delete rows.
- `prv_consents`: one row per answer (student, notice, purpose, yes / no, app or paper, guardian, date on the form). The app can't change or delete rows; the newest answer is in force.
- `prv_requests`: numbered requests (access or erasure), pending → approved → done, or declined. One open request of a kind per child.
- `students.erased_at`: set when a child's data was erased.

Each module reads and erases its own tables through `ctx.personalData.register({ copy, erase })` (`platform/personal-data.ts`).

## 6. API

Under `/api/v1/privacy`: `GET|POST /notice`, `GET /consents`, `GET /students/:id`, `POST /students/:id/paper`, `GET|POST /children/:id` (parent), `GET|POST /requests`, `POST /requests/:id/approve|decline|done`, `GET /requests/:id/copy`.

## 7. Permissions

`privacy:consent:read`, `privacy:consent:record`, `privacy:request:create`: principal and office. `privacy:notice:publish`, `privacy:request:decide`: principal. `privacy:child:consent`: parents, own children.

## 12. Acceptance criteria

- [x] A parent answers only for their own child; a withdrawal keeps the earlier yes on record
- [x] A new notice version asks everyone again
- [x] No erasure while the child is at the school or owes fees
- [x] Erasure keeps receipts, marks and consents, and a sibling's shared contacts

## 13. Rules

Decided by the product owner, 2026-12-19:

1. Parents answer in the parent app, purpose by purpose; the office records signed paper forms. Each answer keeps the notice version, time and who gave it, and can be withdrawn. The school writes the text and a lawyer reviews it.
2. Erasure only after the child has left and with no dues, each one approved by the principal. Erased: photo, documents, contacts, health and diary content. Kept: name, admission number, fee receipts, marks, certificates.

Choices made while building:

3. Nothing is ticked beforehand, and a parent answers every purpose before saving.
4. After a new version the earlier answer stands until the parent answers again; the register shows who is still to answer.
5. Any guardian can answer for a child and the newest answer counts.
6. "No dues" uses the same rule as a Transfer Certificate: what fell due by the leaving date. It is checked while `fees` is on.
7. "Contacts" means the address, the link to the parents, and each parent's name, mobile, email, occupation and app login. A parent who still has another child's record at the school, erased children aside, keeps theirs, and so does a login that also belongs to staff.
8. Diary pages name no child, so what is erased is the notes about the child and the parents' "Seen".
9. The principal types the admission number to confirm. Erasing can't be undone.
10. Privacy never becomes view only for an unpaid invoice.
11. The copy names the people who may collect the child, or did, with their relation, but not their phone, ID or photo: those are the collector's own data.
12. A parent can delete their own login at any time (`core-auth.md §6`). That is not an erasure: the child's record, the school's contact details for the parent and the consents stay under the rules above.

Open, to decide with the lawyer:

- Records the decision doesn't name are **kept** for now: date of birth, category, last 4 of Aadhaar, APAAR and PEN, attendance and leave notes, homework hand-ins, pickup people and gate passes, transport, hostel, library, messages sent, and a converted admission application (it has the parent's contacts).
- The audit log can't be edited, so old values in it stay. So do nightly backups until they expire (30 nights, 12 months).
- The data copy covers the register, attendance, fees, marks, homework, diary, health, library books, bus, hostel, gate records and consents, certificates, the RTE seat, scholarships and the admission application. **Messages sent by SMS or email are left out:** they are stored per parent and can name a brother or sister, so whose copy they belong in is for the lawyer.

## 14. Changelog

- 0.1.0 — notice, consents, requests for a copy or erasure
- 0.2.0 — the data copy includes homework, library books, bus, hostel and gate records
