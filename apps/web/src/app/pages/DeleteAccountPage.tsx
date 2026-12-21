import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { Button, Dialog, DialogContent, ErrorState, Skeleton, toast, FormActions } from '@usms/ui';
import { api, unwrap } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { t } from '../../lib/i18n';
import { PublicPage } from '../../lib/PublicPage';

const PAGE = '/delete-account';

/**
 * Deleting a parent's own account (ADR-030 (9)). Open without signing in too: Google Play links to
 * it, for people who no longer have the app. Staff logins are ended by the school.
 */
export function DeleteAccountPage() {
  const { status, user, signOut } = useAuth();
  const navigate = useNavigate();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const signedIn = status === 'signed-in';
  const account = useQuery({
    queryKey: ['account-deletion', user?.id],
    queryFn: () => unwrap(api.GET('/api/v1/me/account')),
    enabled: signedIn && !deleted,
    staleTime: 0,
  });

  const toSignIn = () => void navigate({ to: '/login', search: { redirect: PAGE } });
  const remove = async () => {
    setBusy(true);
    try {
      await unwrap(api.DELETE('/api/v1/me/account'));
      setDeleted(true);
      await signOut();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('Your account was not deleted. Try again.'));
      void account.refetch();
    } finally {
      setSure(false);
      setBusy(false);
    }
  };

  if (deleted)
    return (
      <Page title={t('Your account is deleted')}>
        <p className="text-muted">
          {t(
            'You are signed out everywhere. If you need the app again, ask the school office to turn it on for you.',
          )}
        </p>
        <Link to="/login" className="text-brand-text underline-offset-4 hover:underline">
          {t('To the sign-in page')}
        </Link>
      </Page>
    );

  return (
    <Page title={t('Delete your account')}>
      <p className="text-muted">
        {t('For parents who use EakPustak Gurukul, on the website or in the app.')}
      </p>
      <List
        title={t('What is deleted')}
        items={[
          t('Your sign-in: name, mobile number, email and password'),
          t('Your notifications, and the phones and browsers you signed in on'),
        ]}
      />
      <List
        title={t('What stays with the school')}
        items={[
          t('Your child’s school record, with the contact details the school keeps for you'),
          t('Fee receipts, and the answers you gave the school, such as consents'),
        ]}
      />
      <p className="text-sm text-muted">
        {t('To have your child’s data erased as well, ask the school office.')}{' '}
        <Link to="/privacy-policy" className="underline underline-offset-2">
          {t('Privacy policy')}
        </Link>
      </p>

      {status === 'loading' || (signedIn && account.isPending) ? (
        <Skeleton className="h-10 w-full" />
      ) : !signedIn ? (
        <>
          <p>{t('Sign in first, so that nobody else can delete your account.')}</p>
          <Button variant="primary" onClick={toSignIn}>
            {t('Sign in to delete')}
          </Button>
        </>
      ) : account.isError ? (
        <ErrorState title={t('Can’t load this right now')} onRetry={() => void account.refetch()} />
      ) : !account.data!.allowed ? (
        <p>{t('This login is part of your work at the school. Ask the school to end it.')}</p>
      ) : account.data!.signInAgain ? (
        <>
          <p>{t('To be sure it’s you, sign in again and then delete your account.')}</p>
          <Button variant="primary" onClick={() => void signOut().then(toSignIn)}>
            {t('Sign in again')}
          </Button>
        </>
      ) : (
        <Button variant="destructive" onClick={() => setSure(true)}>
          {t('Delete my account')}
        </Button>
      )}
      {signedIn ? (
        <Link to="/" className="text-sm text-muted underline-offset-4 hover:underline">
          {t('Keep my account')}
        </Link>
      ) : null}

      <Dialog open={sure} onOpenChange={setSure}>
        <DialogContent
          title={t('Delete your account?')}
          description={t('This can’t be undone. You will be signed out on every device.')}
        >
          <FormActions>
            <Button variant="ghost" onClick={() => setSure(false)}>
              {t('Keep my account')}
            </Button>
            <Button variant="destructive" loading={busy} onClick={() => void remove()}>
              {t('Delete')}
            </Button>
          </FormActions>
        </DialogContent>
      </Dialog>
    </Page>
  );
}

function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <PublicPage width="text" className="gap-5">
      <h1 className="font-display text-2xl font-semibold">{title}</h1>
      {children}
    </PublicPage>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium">{title}</h2>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-muted">
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </section>
  );
}
