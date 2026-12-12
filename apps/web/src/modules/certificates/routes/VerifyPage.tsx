import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { CheckCircle2, SearchX, XCircle } from 'lucide-react';
import { CERTIFICATE_TYPE_LABEL } from '@usms/shared';
import { Card, ErrorState, Logo, Skeleton, ThemeSwitch } from '@usms/ui';
import { ApiError, api, unwrap } from '../../../lib/api';
import { formatDate } from '../../../lib/format';

/** Public page behind a certificate's QR code (certificates.md §13 (4)): the minimum only. */
export default function VerifyPage() {
  const { code } = useParams({ strict: false }) as { code?: string };
  const q = useQuery({
    queryKey: ['certificates', 'verify', code],
    enabled: !!code,
    retry: false,
    queryFn: () =>
      unwrap(api.GET('/api/v1/certificates/verify/{code}', { params: { path: { code: code! } } })),
  });
  const notFound =
    q.error instanceof ApiError &&
    (q.error.status === 404 || q.error.status === 400 || q.error.status === 403);
  const v = q.data;

  return (
    <div className="min-h-dvh bg-bg">
      <header className="flex items-center justify-between border-b border-border px-4 py-3 sm:px-8">
        <Logo />
        <ThemeSwitch />
      </header>
      <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-10">
        {q.isPending ? (
          <Skeleton className="h-64" />
        ) : notFound ? (
          <Card className="flex flex-col items-center gap-3 p-8 text-center">
            <SearchX aria-hidden className="size-10 text-muted" />
            <h1 className="text-xl font-semibold">Certificate not found</h1>
            <p className="text-sm text-muted">
              This code doesn’t match a certificate issued by this school. Check that you scanned
              the code on the certificate, or contact the school office.
            </p>
          </Card>
        ) : q.isError ? (
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        ) : v ? (
          <Card className="flex flex-col gap-5 p-6" aria-live="polite">
            <div className="flex flex-col items-center gap-2 text-center">
              {v.status === 'valid' ? (
                <CheckCircle2 aria-hidden className="size-12 text-success" />
              ) : (
                <XCircle aria-hidden className="size-12 text-danger" />
              )}
              <h1 className="text-2xl font-semibold">
                {v.status === 'valid' ? 'Valid certificate' : 'Cancelled by the school'}
              </h1>
              <p className="text-sm text-muted">
                {v.status === 'valid'
                  ? 'The school issued this certificate and it has not been cancelled.'
                  : 'The school issued this certificate and later cancelled it. It is no longer valid.'}
              </p>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted">School</dt>
              <dd className="font-medium">{v.school}</dd>
              <dt className="text-muted">Certificate</dt>
              <dd>{CERTIFICATE_TYPE_LABEL[v.type]}</dd>
              <dt className="text-muted">Number</dt>
              <dd className="font-mono">{v.number}</dd>
              <dt className="text-muted">Issued on</dt>
              <dd>{formatDate(v.issuedOn)}</dd>
              <dt className="text-muted">Student</dt>
              <dd>{v.student}</dd>
            </dl>
            <p className="text-xs text-muted">
              Compare these with the printed certificate. For anything more, contact the school.
            </p>
          </Card>
        ) : null}
      </main>
    </div>
  );
}
