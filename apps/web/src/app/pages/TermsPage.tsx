import { Link } from '@tanstack/react-router';
import { PublicPage } from '../../lib/PublicPage';
import { Contact, List, Part } from './legal';

/** Shown at the top; change it with every change of substance. */
export const TERMS_UPDATED = '22 December 2026';

const LINK = 'text-brand-text underline underline-offset-2';

/**
 * Terms of service for the people who use Gurukul: parents and school staff. The school's own
 * agreement with EakPustak (plan, prices, invoices: ADR-026) is apart from these. Open to everyone.
 * Not legal advice: a lawyer reads it before the app is published.
 */
export function TermsPage() {
  return (
    <PublicPage width="form">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-[-0.03em] text-balance sm:text-3xl">
          Terms of service
        </h1>
        <p className="text-sm text-muted">
          EakPustak Gurukul, the website and the Android app · Last updated {TERMS_UPDATED}
        </p>
      </div>

      <Part title="About these terms">
        <p>
          Gurukul is a school management service run by EakPustak for schools. These terms are for
          the people who use it: parents and guardians, and the school’s staff. By signing in you
          agree to them. Your school has its own agreement with EakPustak.
        </p>
      </Part>

      <Part title="Your account">
        <List
          items={[
            'Your school gives you your login. You can’t sign up on your own.',
            'Keep your password and sign-in codes to yourself. Don’t let anyone else use your login.',
            'Tell the school office at once if you think someone else has used it.',
            'The school decides what you can see and do, and can turn your access off.',
          ]}
        />
      </Part>

      <Part title="Using Gurukul fairly">
        <p>Please don’t:</p>
        <List
          items={[
            'try to see information that isn’t yours, or another family’s child’s;',
            'upload anything unlawful, hurtful or that isn’t yours to share;',
            'try to break, overload or get around the app’s security;',
            'copy, sell or reuse the app or other people’s information.',
          ]}
        />
        <p>
          The school or EakPustak may stop an account that is misused, and may report it where the
          law requires.
        </p>
      </Part>

      <Part title="What you add">
        <p>
          Homework answers, photos, messages and requests you add stay yours. You let the school and
          EakPustak keep them and show them to the people at the school who need them, to run
          Gurukul. How we handle personal information is in our{' '}
          <Link to="/privacy-policy" className={LINK}>
            privacy policy
          </Link>
          .
        </p>
      </Part>

      <Part title="The school’s records">
        <p>
          Attendance, marks, results, fees and notices are the school’s records. If something looks
          wrong, ask the school office: only the school can correct it.
        </p>
      </Part>

      <Part title="Paying fees">
        <List
          items={[
            'Fees are paid to the school. What is owed, due dates and late fines are set by the school.',
            'Online payments go through the payment company your school chose. Card and bank details go to it, never to us.',
            'The school may add a convenience fee for paying online; you see it before you pay.',
            'Receipts are issued by the school. Refunds and cancellations are decided by the school.',
          ]}
        />
      </Part>

      <Part title="Keeping it running">
        <p>
          We work to keep Gurukul available and your information safe, but it may sometimes be down
          for maintenance or because of a fault. Keep your own copies of anything you need, such as
          receipts and report cards.
        </p>
      </Part>

      <Part title="Ending">
        <p>
          A parent can delete their own login at any time:{' '}
          <Link to="/delete-account" className={LINK}>
            Delete your account
          </Link>
          . Staff logins are ended by the school. Your child’s school record stays with the school.
        </p>
      </Part>

      <Part title="Changes">
        <p>When these terms change, the new date shows at the top of this page.</p>
      </Part>

      <Part title="Questions">
        <p>
          Ask your school office first. You can also write to EakPustak at <Contact />.
        </p>
      </Part>
    </PublicPage>
  );
}
