import { Link } from '@tanstack/react-router';
import { ArrowLeft, IdCard, Printer } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useMemo, useState } from 'react';
import type { IdCards } from '@usms/shared';
import { Button, Card, cn, EmptyState, ErrorState, inputClass, Skeleton } from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { SchoolLogo } from '../../../lib/SchoolLogo';
import { formatDate } from '../../../lib/format';
import { useClassOptions, useIdCards } from '../api';

const LIST: string = '/students';
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

/** QR codes hold the admission no. only (no personal data), for scanning at the gate later. */
function useQrCodes(cards: IdCards['cards'] | undefined) {
  const [codes, setCodes] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!cards?.length) return;
    let alive = true;
    void Promise.all(
      cards.map(
        async (c) =>
          [
            c.studentId,
            await QRCode.toDataURL(`ADM:${c.admissionNo}`, {
              margin: 0,
              width: 160,
              errorCorrectionLevel: 'M',
            }),
          ] as const,
      ),
    ).then((pairs) => alive && setCodes(Object.fromEntries(pairs)));
    return () => {
      alive = false;
    };
  }, [cards]);
  return codes;
}

export default function IdCardsPage() {
  const classes = useClassOptions();
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const cls = classes.data?.data.find((c) => c.id === classId);
  const q = useIdCards(sectionId);
  const qr = useQrCodes(q.data?.cards);
  const missingPhotos = useMemo(
    () => q.data?.cards.filter((c) => !c.photoUrl).length ?? 0,
    [q.data],
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 print:hidden">
        <Link
          to={LIST}
          className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text"
        >
          <ArrowLeft className="size-4" /> Students
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex max-w-2xl flex-col gap-1">
            <h1 className="text-[2rem] font-semibold">ID cards</h1>
            <p className="text-muted">
              Standard card size (85.6 × 54 mm), 10 per A4 sheet. Print on card stock, or choose
              “Save as PDF” in the print dialog.
            </p>
          </div>
          <div className="flex items-end gap-2">
            <select
              aria-label="Class"
              value={classId}
              onChange={(e) => {
                setClassId(e.target.value);
                const c = classes.data?.data.find((x) => x.id === e.target.value);
                setSectionId(c?.sections.length === 1 ? c.sections[0]!.id : '');
              }}
              className={cn(inputClass, 'w-44')}
            >
              <option value="">Choose class…</option>
              {classes.data?.data.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Section"
              value={sectionId}
              disabled={!cls}
              onChange={(e) => setSectionId(e.target.value)}
              className={cn(inputClass, 'w-28')}
            >
              <option value="">Section…</option>
              {cls?.sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <Button
              variant="primary"
              disabled={!q.data?.cards.length}
              onClick={() => window.print()}
            >
              <Printer /> Print
            </Button>
          </div>
        </div>
        {q.data && missingPhotos ? (
          <p className="text-sm text-warning">
            {missingPhotos} {missingPhotos === 1 ? 'student has' : 'students have'} no photo yet —
            their card shows initials. Add photos from each student's profile.
          </p>
        ) : null}
      </div>

      {!sectionId ? (
        <Card className="print:hidden">
          <EmptyState icon={<IdCard />} title="Choose a class and section">
            Cards are printed one section at a time.
          </EmptyState>
        </Card>
      ) : q.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : q.error || !q.data ? (
        <ErrorState
          detail={q.error?.message ?? 'Could not load the cards.'}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : q.data.cards.length === 0 ? (
        <p className="text-sm text-muted print:hidden">
          {q.data.placement} has no active students.
        </p>
      ) : (
        <div className="id-sheet grid grid-cols-[repeat(auto-fill,85.6mm)] justify-center gap-[4mm] print:grid-cols-[85.6mm_85.6mm] print:gap-[4mm]">
          {q.data.cards.map((c) => (
            <article
              key={c.studentId}
              className="id-card relative flex h-[54mm] w-[85.6mm] flex-col overflow-hidden rounded-[3mm] border border-dashed border-neutral-400 bg-white text-[2.6mm] leading-tight text-neutral-900"
            >
              <header className="flex items-center justify-between gap-[2mm] border-b-[0.6mm] border-[#0068d6] px-[3mm] py-[1.6mm]">
                <SchoolLogo className="size-[8mm]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[3.2mm] font-semibold">{q.data.school.name}</p>
                  <p className="truncate text-[2.1mm] text-neutral-600">
                    {[q.data.school.address, q.data.school.phone].filter(Boolean).join(' · ') ||
                      'Student identity card'}
                  </p>
                </div>
                <span className="shrink-0 rounded-[1mm] bg-neutral-900 px-[1.5mm] py-[0.5mm] text-[2.1mm] font-medium text-white">
                  {q.data.year.label}
                </span>
              </header>
              <div className="flex flex-1 gap-[2.5mm] px-[3mm] py-[2mm]">
                {c.photoUrl ? (
                  <img
                    src={c.photoUrl}
                    alt=""
                    className="h-[26mm] w-[20mm] shrink-0 rounded-[1mm] object-cover"
                  />
                ) : (
                  <div className="grid h-[26mm] w-[20mm] shrink-0 place-items-center rounded-[1mm] bg-neutral-200 text-[5mm] font-semibold text-neutral-500">
                    {initials(c.name)}
                  </div>
                )}
                <dl className="flex min-w-0 flex-1 flex-col gap-[0.7mm]">
                  <dt className="sr-only">Name</dt>
                  <dd className="truncate text-[3.4mm] font-semibold">{c.name}</dd>
                  <Row label="Class">
                    {q.data.placement}
                    {c.rollNo ? `, roll ${c.rollNo}` : ''}
                  </Row>
                  <Row label="Adm. no.">{c.admissionNo}</Row>
                  <Row label="Born">{formatDate(c.dob)}</Row>
                  {c.bloodGroup ? <Row label="Blood">{c.bloodGroup}</Row> : null}
                  {c.guardianName ? <Row label="Parent">{c.guardianName}</Row> : null}
                  {c.guardianPhone ? (
                    <Row label="Phone">
                      {c.guardianPhone.slice(0, 5)} {c.guardianPhone.slice(5)}
                    </Row>
                  ) : null}
                </dl>
                {qr[c.studentId] ? (
                  <img
                    src={qr[c.studentId]}
                    alt=""
                    className="mt-auto size-[14mm] shrink-0 self-end"
                  />
                ) : null}
              </div>
              <footer className="px-[3mm] pb-[1.4mm] text-[2mm] text-neutral-500">
                Valid till {formatDate(q.data.year.validTill)}
              </footer>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-[1.5mm]">
      <dt className="w-[11mm] shrink-0 text-neutral-500">{label}</dt>
      <dd className="min-w-0 truncate">{children}</dd>
    </div>
  );
}
