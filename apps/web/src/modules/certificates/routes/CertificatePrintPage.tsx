import { Link, useParams } from '@tanstack/react-router';
import { ArrowLeft, Printer } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { CERTIFICATE_TYPE_LABEL, todayIst } from '@usms/shared';
import { Button, ErrorState, Skeleton } from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { formatDate } from '../../../lib/format';
import { useCertificate } from '../api';
import { certificateText } from '../wording';

// Module routes are registered at runtime, so they aren't in the router's typed path union.
const REGISTER: string = '/certificates';

/** QR of the public verify link on this site (certificates.md §13 (4), (9)). */
function useQr(path: string | null) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    void QRCode.toDataURL(`${window.location.origin}${path}`, {
      margin: 0,
      width: 200,
      errorCorrectionLevel: 'M',
    }).then((x) => alive && setSrc(x));
    return () => {
      alive = false;
    };
  }, [path]);
  return src;
}

/** An issued certificate on A4, with the school's letterhead and a QR to verify it. */
export default function CertificatePrintPage() {
  const { id } = useParams({ strict: false }) as { id?: string };
  const q = useCertificate(id);
  const qr = useQr(q.data?.verifyPath ?? null);

  if (q.isLoading) return <Skeleton className="mx-auto h-[36rem] w-full max-w-3xl" />;
  if (q.error)
    return (
      <ErrorState
        detail={q.error.message}
        requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  const c = q.data;
  if (!c) return null;
  const back = (
    <Link
      to={REGISTER}
      className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text"
    >
      <ArrowLeft className="size-4" /> Certificates
    </Link>
  );
  if (!c.number || !c.content || !c.school || !c.decidedAt)
    return (
      <div className="flex flex-col gap-4">
        {back}
        <p className="text-sm text-muted">Only an issued certificate can be printed.</p>
      </div>
    );
  const cancelled = c.status === 'cancelled';
  const s = c.school;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        {back}
        <Button variant="primary" onClick={() => window.print()}>
          <Printer /> Print
        </Button>
      </div>

      <article
        aria-label={`${CERTIFICATE_TYPE_LABEL[c.type]} ${c.number}`}
        className="relative mx-auto flex min-h-[27cm] w-full max-w-3xl flex-col rounded-[var(--radius-card)] border border-border bg-white p-10 text-[15px] leading-relaxed text-neutral-900 print:min-h-[26cm] print:max-w-none print:rounded-none print:border-0 print:p-0"
      >
        {cancelled ? (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-7xl font-bold tracking-widest text-red-600/25 [transform:rotate(-24deg)]"
          >
            CANCELLED
          </span>
        ) : null}
        <header className="flex flex-col items-center gap-0.5 border-b-2 border-neutral-800 pb-4 text-center">
          <h1 className="text-2xl font-semibold">{s.name}</h1>
          {s.address ? <p className="text-sm">{s.address}</p> : null}
          <p className="text-xs text-neutral-600">
            {[
              s.phone ? `Phone ${s.phone}` : null,
              s.affiliationNo ? `Affiliation no. ${s.affiliationNo}` : null,
              s.udiseCode ? `UDISE ${s.udiseCode}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </header>

        <div className="mt-4 flex justify-between text-sm">
          <span>
            No. <span className="font-mono font-medium">{c.number}</span>
          </span>
          <span>Date: {formatDate(todayIst(new Date(c.decidedAt)))}</span>
        </div>

        <h2 className="mt-8 text-center text-xl font-semibold uppercase tracking-[0.2em] underline underline-offset-8">
          {CERTIFICATE_TYPE_LABEL[c.type]}
        </h2>

        <div className="mt-10 flex flex-col gap-5 text-justify">
          {certificateText(c.type, c.content).map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>

        <footer className="mt-auto flex items-end justify-between gap-6 pt-16">
          <div className="flex items-end gap-3">
            {qr ? <img src={qr} alt="" className="size-24" /> : <div className="size-24" />}
            <p className="max-w-[16rem] text-xs text-neutral-600">
              Scan to check this certificate with the school.
            </p>
          </div>
          <div className="text-center text-sm">
            <div className="mb-1 h-12 w-48 border-b border-neutral-800" />
            Principal
          </div>
        </footer>
      </article>
    </div>
  );
}
