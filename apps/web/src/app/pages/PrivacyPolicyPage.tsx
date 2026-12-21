import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { PublicPage } from '../../lib/PublicPage';

/** Shown at the top; change it with every change of substance. */
export const POLICY_UPDATED = '21 December 2026';
/** Where questions and complaints about personal data go, besides the school office. */
export const PRIVACY_CONTACT = 'privacy@eakpustak.com';

/**
 * The privacy policy of the app and the website (Google Play asks for one at a public address,
 * `docs/google-play-checklist.md`). Open to everyone, signed in or not. It says what the code does:
 * when a module starts keeping something new, say so here. Not legal advice: a lawyer reads it
 * before the app is published.
 */
export function PrivacyPolicyPage() {
  return (
    <PublicPage width="form">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-[-0.03em] text-balance sm:text-3xl">
          Privacy policy
        </h1>
        <p className="text-sm text-muted">
          EakPustak Gurukul, the website and the Android app · Last updated {POLICY_UPDATED}
        </p>
      </div>

      <Part title="Who we are">
        <p>
          Gurukul is a school management service run by EakPustak for schools. A school uses it to
          keep its students’ records, and parents and staff use it to see and do their part.
        </p>
        <p>
          <strong>Your child’s school decides</strong> what it records about your child and why.
          EakPustak keeps and handles that information on the school’s behalf, only to run Gurukul
          for it. We never use it for anything else.
        </p>
      </Part>

      <Part title="Who uses Gurukul">
        <p>
          Parents and guardians, and the school’s staff. Children do not have logins. You can only
          sign in when your school has turned Gurukul on for you, with a school code from the
          school.
        </p>
      </Part>

      <Part title="What is kept, and why">
        <Table
          rows={[
            [
              'Your name, mobile number, email and address',
              'Your login, and so the school can reach you',
            ],
            [
              'Your child’s school record: class, attendance, marks, homework, diary notes, timetable',
              'What the school keeps about its students',
            ],
            [
              'Health notes, when the school uses them',
              'Care at school. Kept sealed; only the school nurse and the principal see all of it',
            ],
            ['Photos and files you or the school add', 'Homework, documents, ID cards'],
            [
              'Fees: amounts, receipts and payments',
              'School fees. Card and bank details go to the payment company, never to us',
            ],
            ['Your choices about consent', 'So the school knows what you agreed to, and when'],
            [
              'Sign-ins: when, and the phone or browser',
              'To keep your account safe, and to warn you of an unusual sign-in',
            ],
            [
              'A notification address for your phone, from Google Firebase',
              'To send you notifications. Removed when you sign out',
            ],
          ]}
        />
        <p>
          The school may also keep visitor and gate records, library loans, bus and hostel details
          and staff records, when it uses those parts of Gurukul.
        </p>
      </Part>

      <Part title="What we never do">
        <List
          items={[
            'No advertising, and no tracking for advertising.',
            'We don’t sell or rent personal information to anyone.',
            'Notifications on your phone never show a child’s name: only that something is new.',
          ]}
        />
      </Part>

      <Part title="Who else handles it">
        <p>Only the companies needed to run what the school uses, each for that purpose:</p>
        <List
          items={[
            'Google Firebase, to deliver notifications to the app.',
            'Google’s scanner on the phone, to read the school’s QR code and book barcodes.',
            'The payment company your school chose, when you pay fees online.',
            'The SMS and email companies your school or EakPustak uses, to send codes and messages.',
            'Our hosting provider, which keeps the servers and backups.',
          ]}
        />
        <p>
          We share information with anyone else only when the law requires it, or when the school
          asks us to.
        </p>
      </Part>

      <Part title="How long it is kept">
        <List
          items={[
            'A student’s record is kept while the school uses Gurukul and needs it.',
            'Applications for a place that never led to admission: erased a year after the year they were for.',
            'Visitors’ details at the gate: erased a year after the visit.',
            'Health notes: erased three years after the child leaves.',
            'Backups: daily copies for 30 days, monthly copies for 12 months.',
            'Fee receipts, marks and certificates stay, as schools must keep them.',
          ]}
        />
      </Part>

      <Part title="Your choices and rights">
        <List
          items={[
            'See your child’s information in the app, and ask the school for a copy.',
            'Ask the school to correct something that is wrong; you can suggest changes to health notes in the app.',
            'Give or withdraw consent for extra uses, under Privacy in the app.',
            'Ask the school to erase your child’s information after they leave. Receipts, marks and certificates are kept.',
          ]}
        />
        <p>
          Parents can delete their own login at any time:{' '}
          <Link to="/delete-account" className="text-brand-text underline underline-offset-2">
            Delete your account
          </Link>
          .
        </p>
      </Part>

      <Part title="Keeping it safe">
        <List
          items={[
            'Everything travels encrypted between your phone and our servers.',
            'Health notes and bank details are sealed with their own key.',
            'Each person sees only what their role allows; changes are logged.',
            'Principals, accountants and administrators sign in with a second step.',
          ]}
        />
      </Part>

      <Part title="Changes">
        <p>When this policy changes, the new date shows at the top of this page.</p>
      </Part>

      <Part title="Questions and complaints">
        <p>
          Ask your school office first: it answers for your child’s record. You can also write to
          EakPustak at{' '}
          <a
            href={`mailto:${PRIVACY_CONTACT}`}
            className="text-brand-text underline underline-offset-2"
          >
            {PRIVACY_CONTACT}
          </a>
          .
        </p>
      </Part>
    </PublicPage>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 text-[0.964rem] leading-relaxed">
      <h2 className="text-lg font-semibold tracking-[-0.01em]">{title}</h2>
      {children}
    </section>
  );
}

function List({ items }: { items: string[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-5 marker:text-muted">
      {items.map((i) => (
        <li key={i}>{i}</li>
      ))}
    </ul>
  );
}

/** Two columns from 640 px; on a phone each row is the thing, then why under it. */
function Table({ rows }: { rows: Array<[string, string]> }) {
  return (
    <dl className="flex flex-col divide-y divide-border rounded-[var(--radius-card)] border border-border">
      {rows.map(([what, why]) => (
        <div key={what} className="grid gap-1 p-3 sm:grid-cols-2 sm:gap-4">
          <dt className="font-medium">{what}</dt>
          <dd className="text-muted">{why}</dd>
        </div>
      ))}
    </dl>
  );
}
