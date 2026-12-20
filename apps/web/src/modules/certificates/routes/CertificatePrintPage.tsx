import { Link, useParams, useSearch } from '@tanstack/react-router';
import { ArrowLeft, Printer } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { CERTIFICATE_TYPE_LABEL, formatPaise, todayIst } from '@usms/shared';
import { Button, ErrorState, Skeleton } from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { Letterhead } from '../../../lib/SchoolLogo';
import { formatDate } from '../../../lib/format';
import { useCertificate } from '../api';
import { certificateText, tcRows } from '../wording';
import { printPage } from '../../../lib/documents';
import { publicUrl } from '../../../lib/address';

// Module routes are registered at runtime, so they aren't in the router's typed path union.
const REGISTER: string = '/certificates';

/** QR of the public verify link on this site (certificates.md §13 (4), (9)). */
function useQr(path: string | null) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    void QRCode.toDataURL(publicUrl(path), {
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
  const { copy } = useSearch({ strict: false }) as { copy?: string | number };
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
      className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text touch:min-h-11"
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
  // A duplicate copy (§13 (14)): same number, marked DUPLICATE with the copy's date.
  const dup = copy ? (c.copies.find((x) => x.copyNo === Number(copy)) ?? null) : null;
  const issuedOn = todayIst(new Date(c.decidedAt));
  const tc = c.type === 'tc' && c.content.tc ? c.content : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        {back}
        <Button variant="primary" onClick={printPage}>
          <Printer /> Print
        </Button>
      </div>

      <article
        aria-label={`${CERTIFICATE_TYPE_LABEL[c.type]} ${c.number}`}
        className="relative mx-auto flex min-h-[27cm] w-full max-w-3xl flex-col rounded-[var(--radius-card)] border border-border bg-white p-5 text-[15px] leading-relaxed text-neutral-900 sm:p-10 print:min-h-[26cm] print:max-w-none print:rounded-none print:border-0 print:p-0"
      >
        {cancelled ? (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-7xl font-bold tracking-widest text-red-600/25 [transform:rotate(-24deg)]"
          >
            CANCELLED
          </span>
        ) : dup ? (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-7xl font-bold tracking-widest text-neutral-500/20 [transform:rotate(-24deg)]"
          >
            DUPLICATE
          </span>
        ) : null}
        <Letterhead logo={tc ? 'size-16' : 'size-20'} className="border-b-2 border-neutral-800">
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
        </Letterhead>

        <div className="mt-4 flex flex-wrap justify-between gap-x-6 text-sm print:flex-nowrap print:gap-0">
          <span>
            No. <span className="font-mono font-medium">{c.number}</span>
          </span>
          <span>
            Date: {formatDate(issuedOn)}
            {dup
              ? ` · Duplicate copy ${dup.copyNo}, ${formatDate(todayIst(new Date(dup.issuedAt)))}`
              : ''}
          </span>
        </div>

        <h2
          className={`${tc ? 'mt-8 print:mt-4' : 'mt-8'} text-center text-xl font-semibold uppercase tracking-[0.2em] underline underline-offset-8`}
        >
          {CERTIFICATE_TYPE_LABEL[c.type]}
        </h2>

        {tc ? (
          <>
            <p className="mt-6 flex flex-wrap justify-between gap-x-6 text-sm">
              <span>Admission no. {tc.admissionNo}</span>
              {tc.tc!.auto.apaarId ? <span>APAAR ID {tc.tc!.auto.apaarId}</span> : null}
              {tc.tc!.auto.udisePen ? <span>PEN {tc.tc!.auto.udisePen}</span> : null}
            </p>
            {/* 24 rows, signatures and the QR code fit one printed A4 page. */}
            <table className="mt-4 w-full border-collapse text-[13px] leading-snug print:mt-2 print:text-[12px] print:[&_td]:py-[3px]">
              <tbody>
                {tcRows(tc, issuedOn).map(([label, value], i) => (
                  <tr key={label} className="border-b border-neutral-300 align-top">
                    <td className="w-8 py-1.5 pr-2 tabular-nums">{i + 1}.</td>
                    <td className="w-[46%] py-1.5 pr-3">{label}</td>
                    <td className="py-1.5 font-medium">{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <div className="mt-10 flex flex-col gap-5 text-justify">
            {certificateText(c.type, c.content).map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
        {c.type === 'fee' && c.content.fee ? <FeeTable fee={c.content.fee} /> : null}

        {tc ? (
          <div className="mt-auto flex flex-wrap items-end justify-between gap-6 pt-12 sm:flex-nowrap print:flex-nowrap print:pt-4">
            {['Class teacher', 'Checked by', 'Principal'].map((who) => (
              <div key={who} className="text-center text-sm">
                <div className="mb-1 h-10 w-40 border-b border-neutral-800" />
                {who}
              </div>
            ))}
          </div>
        ) : null}
        <footer
          className={`flex flex-wrap items-end justify-between gap-6 sm:flex-nowrap print:flex-nowrap ${tc ? 'pt-6 print:pt-3' : 'mt-auto pt-16'}`}
        >
          <div className="flex min-w-0 items-end gap-3">
            {qr ? (
              <img src={qr} alt="" className="size-24 shrink-0" />
            ) : (
              <div className="size-24 shrink-0" />
            )}
            <p className="max-w-48 text-xs sm:w-48 print:w-48 text-neutral-600">
              Scan to check this certificate with the school.
            </p>
          </div>
          {tc ? null : (
            <div className="text-center text-sm">
              <div className="mb-1 h-12 w-48 border-b border-neutral-800" />
              Principal
            </div>
          )}
        </footer>
      </article>
    </div>
  );
}

type Fee = NonNullable<NonNullable<ReturnType<typeof useCertificate>['data']>['content']>['fee'];

/** A fee certificate's amounts by head and its receipts (certificates.md §13 (21)). */
function FeeTable({ fee }: { fee: NonNullable<Fee> }) {
  const rows: Array<[string, number, boolean]> = [
    ...fee.heads.map((h): [string, number, boolean] => [h.name, h.paise, h.tuition]),
    ...(fee.chargesPaise
      ? [['Other charges', fee.chargesPaise, false] as [string, number, boolean]]
      : []),
    ...(fee.finesPaise ? [['Late fines', fee.finesPaise, false] as [string, number, boolean]] : []),
    ...(fee.advancePaise
      ? [['Paid in advance (not used yet)', fee.advancePaise, false] as [string, number, boolean]]
      : []),
  ];
  return (
    <div className="mt-6 flex flex-col gap-4 text-sm">
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b-2 border-neutral-800 text-left">
            <th className="py-1.5 font-medium">Fee</th>
            <th className="py-1.5 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, paise, tuition]) => (
            <tr key={name} className="border-b border-neutral-300">
              <td className="py-1.5">
                {name}
                {tuition && !/tuition/i.test(name) ? ' (tuition)' : ''}
              </td>
              <td className="py-1.5 text-right tabular-nums">{formatPaise(paise)}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="py-1.5">Total paid</td>
            <td className="py-1.5 text-right tabular-nums">{formatPaise(fee.totalPaise)}</td>
          </tr>
          <tr className="font-semibold">
            <td className="py-1.5">Of which tuition fees</td>
            <td className="py-1.5 text-right tabular-nums">{formatPaise(fee.tuitionPaise)}</td>
          </tr>
        </tbody>
      </table>
      {fee.convenienceFeePaise ? (
        <p className="text-xs text-neutral-600">
          Online payment charges of {formatPaise(fee.convenienceFeePaise)} were also paid; they are
          not school fees.
        </p>
      ) : null}
      <p className="text-xs text-neutral-600">
        Receipts:{' '}
        {fee.receipts
          .map((r) => `${r.receiptNo} (${formatDate(r.paidOn)}, ${formatPaise(r.amountPaise)})`)
          .join('; ')}
        .
      </p>
    </div>
  );
}
