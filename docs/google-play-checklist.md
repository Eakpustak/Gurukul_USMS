# Google Play checklist

What Google asks for before Gurukul can be published. Rules checked on 2026-12-19; Google changes them, so look again before sending. **Nothing here has been set up or sent yet.**

## Account

- [ ] **Organization** account in EakPustak's legal name. Google verifies it with a D-U-N-S number, which can take weeks, so start here. An organization account shows its address and contact details on Play.
- [ ] At least two people with access, each with their own login and two-step sign-in
- [ ] Testing: a **personal** account made after 13 November 2023 needs a closed test with at least 12 testers for 14 days without a break before production ([Google's rule](https://support.google.com/googleplay/android-developer/answer/14151465)). It is written for personal accounts; see what Play Console asks of yours

## The app

| Asked for                | Ours                                                                                                                                                     |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android version aimed at | API 37. Google asks for at least 36 from new apps since 31 August 2026 ([rule](https://support.google.com/googleplay/android-developer/answer/11926878)) |
| Format                   | `.aab`, with Play App Signing (`android-release.md`)                                                                                                     |
| Package                  | `com.eakpustak.gurukul`, which can never be changed after the first upload                                                                               |
| Permissions              | Internet; camera (school QR, homework photos); notifications (asked after an explanation). No location, contacts, microphone or storage                  |
| Account deletion         | In the app: profile (initials, top right) → Delete account. On the web: `https://gurukul.eakpustak.com/delete-account`, once live                        |

## Store page

- [ ] Icon: 512 × 512 PNG with transparency, at most 1 MB
- [ ] Feature graphic: 1024 × 500, JPEG or PNG without transparency
- [ ] Phone screenshots, from the demo school only, never a real child ([sizes](https://support.google.com/googleplay/android-developer/answer/9866151))
- [ ] Category Education; contact email; website
- [ ] **Short description** (at most 80 characters). Draft: `Your child's school day: attendance, homework, notices, fees and results.`
- [ ] **Full description.** Draft:

> Gurukul is the app of schools that use EakPustak Gurukul.
>
> Parents see their child's attendance, homework, class diary, notices, results and fees, hand in homework, ask for leave and download receipts. Teachers mark attendance, set homework and enter marks.
>
> What you see depends on what your school uses. You need a school code from your school, and the school turns the app on for you. Without one you can't sign in.
>
> Notifications show only that something is new, never a child's name. English, Hindi and Odia.

## Privacy

- [ ] **Privacy policy** at a public address, linked in Play and in the app. Written 2026-12-21: `https://gurukul.eakpustak.com/privacy-policy` (`PrivacyPolicyPage.tsx`), linked from sign-in, the profile, Delete account and the app's first screen (opened in the phone's browser). Still needs a lawyer before publishing: India's DPDP Act, children's data, and who answers for what between the school and EakPustak; contact address `contact@eakpustak.com` (`LEGAL_CONTACT` in `apps/web/src/app/pages/legal.tsx`, given 2026-12-22)
- [ ] **Terms of service** (optional for Play, linked from the app): `https://gurukul.eakpustak.com/terms` (`TermsPage.tsx`, 2026-12-22). Same lawyer review
- [ ] Store icon: `docs/play-store/play-icon-512.png` (512 × 512, 32-bit, white square)
- [ ] **Data safety form.** What the app really handles, to copy into it:

| Data                                                      | Why                           | Notes                                                                  |
| --------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------- |
| Name, email, phone number, address                        | The account, the school       | Encrypted on the way; the login can be deleted                         |
| Child's school record: attendance, marks, homework, notes | What the app is for           | Kept by the school                                                     |
| Health notes, where the school uses that                  | Care at school                | Sealed on the server                                                   |
| Photos and files people hand in                           | Homework, documents           |                                                                        |
| Payments: amounts and receipts                            | School fees                   | Card details go to the payment company, never to us                    |
| Firebase's address of the phone                           | Notifications                 | Through Google; removed at sign-out                                    |
| App and phone details                                     | Google's QR scanner, Firebase | Google ML Kit and Firebase send these; see their own data-safety pages |

No advertising, no tracking, nothing sold.

- [ ] **Target audience: 18 and over.** Parents and staff use it; children have no logins. Choosing a younger group brings in Google's Families policy
- [ ] **Health** declaration: answer for the health notes
- [ ] **Financial features**: it takes school fees and offers no loans or wallets. Fees are for a real service, so Google Play's own billing isn't used; check the payments policy when filling it in
- [ ] **Content rating** form; **ads**: none

## For Google's reviewer

Reviewers can't receive an SMS code, so give them a login that works with a password:

- [ ] A demo school on the live server with made-up people only
- [ ] A parent with email and password (Settings → Parent sign-in → Password), and a teacher. Not an accountant or principal, who need two-step sign-in
- [ ] In Play Console → App access: the school code, both logins, and "type the school code on the first screen"
- [ ] Keep it working: Google looks again at every release

## Last

- [ ] Internal test, then closed test with a pilot school
- [ ] The eight checks on real phones (`mobile-security.md`)
- [ ] The product owner says yes to publishing
