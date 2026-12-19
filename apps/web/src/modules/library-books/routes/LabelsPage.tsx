import { Link, useSearch } from '@tanstack/react-router';
import JsBarcode from 'jsbarcode';
import { ArrowLeft, Printer, Tags } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { LIBRARY_LABELS_MAX } from '@usms/shared';
import { Button, EmptyState, ErrorState, Field, Input, Skeleton, inputClass } from '@usms/ui';
import { useBootstrap } from '../../../lib/bootstrap';
import { printPage } from '../../../lib/documents';
import { useLabels } from '../api';

/** Sticker sheets sold for A4 printers, in millimetres. */
const SHEETS = {
  '65': { name: '65 a sheet (38 × 21 mm)', cols: 5, rows: 13, w: 38.1, h: 21.2, top: 10.7, left: 4.75, gap: 2.5 }, // prettier-ignore
  '24': { name: '24 a sheet (64 × 34 mm)', cols: 3, rows: 8, w: 63.5, h: 33.9, top: 12.9, left: 7.25, gap: 2.5 }, // prettier-ignore
} as const;
type Size = keyof typeof SHEETS;
type Label = { accessionNo: number; title: string };

/** Labels in sheets; `skip` leaves stickers alone that were used before on the first sheet. */
export function sheetsOf<T>(labels: T[], per: number, skip: number): (T | null)[][] {
  const all: (T | null)[] = [...Array<null>(skip).fill(null), ...labels];
  return Array.from({ length: Math.ceil(all.length / per) }, (_, i) =>
    all.slice(i * per, (i + 1) * per),
  );
}

const num = (v: string) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/** Barcode labels to stick on books (issue #52): the code is the accession number. */
export default function LabelsPage() {
  const { title } = useSearch({ strict: false }) as { title?: string };
  const school = useBootstrap().data?.settings.school.name;
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [noIsbn, setNoIsbn] = useState(false);
  const [size, setSize] = useState<Size>('65');
  const [first, setFirst] = useState('1');
  const q = useLabels({ from: num(from), to: num(to), titleId: title, noIsbn });
  const s = SHEETS[size];
  const per = s.cols * s.rows;
  const skip = Math.min((num(first) ?? 1) - 1, per - 1);
  const labels = q.data?.data ?? [];

  return (
    <div className="flex flex-col gap-6 print:block">
      {/* The sheet's own margins are in the layout below. */}
      <style>{'@media print { @page { size: A4; margin: 0; } }'}</style>
      <div className="flex flex-col gap-4 print:hidden">
        <Link
          to={(title ? `/library-books/${title}` : '/library-books') as string}
          className="flex w-fit items-center gap-1 text-sm text-muted hover:text-text"
        >
          <ArrowLeft aria-hidden className="size-4" /> {title ? 'Book' : 'Library books'}
        </Link>
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-[2rem] font-semibold leading-tight">Barcode labels</h1>
            <p className="text-sm text-muted">
              One label per copy. Stick it on the book, and a scan at the issue desk knows exactly
              which copy it is. Print at 100 %, without “Fit to page”.
            </p>
          </div>
          <Button variant="primary" disabled={!labels.length} onClick={printPage}>
            <Printer aria-hidden /> Print {labels.length || ''}
          </Button>
        </header>
        <div className="flex flex-wrap items-start gap-4">
          <div className="w-32">
            <Field label="From no.">
              {(p) => (
                <Input
                  {...p}
                  inputMode="numeric"
                  value={from}
                  onChange={(e) => setFrom(e.target.value.replace(/\D/g, '').slice(0, 7))}
                />
              )}
            </Field>
          </div>
          <div className="w-32">
            <Field label="To no.">
              {(p) => (
                <Input
                  {...p}
                  inputMode="numeric"
                  value={to}
                  onChange={(e) => setTo(e.target.value.replace(/\D/g, '').slice(0, 7))}
                />
              )}
            </Field>
          </div>
          <div className="w-56">
            <Field label="Sticker sheet">
              {(p) => (
                <select
                  {...p}
                  className={inputClass}
                  value={size}
                  onChange={(e) => setSize(e.target.value as Size)}
                >
                  {Object.entries(SHEETS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <div className="w-44">
            <Field label="Start at sticker" hint="For a half-used sheet">
              {(p) => (
                <Input
                  {...p}
                  inputMode="numeric"
                  value={first}
                  onChange={(e) => setFirst(e.target.value.replace(/\D/g, '').slice(0, 2))}
                />
              )}
            </Field>
          </div>
        </div>
        {title ? null : (
          <label className="flex w-fit items-center gap-2 text-sm">
            <input type="checkbox" checked={noIsbn} onChange={(e) => setNoIsbn(e.target.checked)} />
            Only books without an ISBN barcode of their own
          </label>
        )}
        {q.data?.more ? (
          <p role="status" className="text-sm text-warning">
            These are the first {LIBRARY_LABELS_MAX}. Print them, then start from{' '}
            {labels.at(-1)!.accessionNo + 1}.
          </p>
        ) : null}
      </div>

      {q.isError ? (
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-96" />
      ) : !labels.length ? (
        <EmptyState icon={<Tags />} title="No copies to label">
          No copy in stock has these numbers.
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-6 overflow-x-auto print:block print:overflow-visible">
          {sheetsOf<Label>(labels, per, skip).map((sheet, i) => (
            <div
              key={i}
              className="grid h-[296mm] w-[210mm] shrink-0 content-start bg-white text-black shadow-sm print:shadow-none print:[break-after:page] print:last:[break-after:auto]"
              style={{
                gridTemplateColumns: `repeat(${s.cols}, ${s.w}mm)`,
                gridAutoRows: `${s.h}mm`,
                columnGap: `${s.gap}mm`,
                paddingTop: `${s.top}mm`,
                paddingLeft: `${s.left}mm`,
              }}
            >
              {sheet.map((l, j) => (l ? <Sticker key={j} l={l} school={school} /> : <i key={j} />))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Sticker({ l, school }: { l: Label; school?: string }) {
  const bars = useRef<SVGSVGElement>(null);
  useEffect(() => {
    // The empty strips left and right belong to the code: without them scanners miss it.
    JsBarcode(bars.current, String(l.accessionNo), {
      format: 'CODE128',
      displayValue: false,
      width: 2,
      height: 40,
      margin: 0,
      marginLeft: 20,
      marginRight: 20,
    });
    bars.current!.setAttribute('preserveAspectRatio', 'none');
  }, [l.accessionNo]);
  return (
    <div className="flex min-w-0 flex-col items-center justify-center overflow-hidden px-[2mm] text-center leading-tight">
      <span className="w-full truncate text-[2mm]">{school}</span>
      <svg
        ref={bars}
        role="img"
        aria-label={`Barcode ${l.accessionNo}`}
        className="!h-[45%] !w-[32mm] max-w-full print:[print-color-adjust:exact]"
      />
      <span className="font-mono text-[3mm] font-semibold">{l.accessionNo}</span>
      <span className="w-full truncate text-[2.2mm]">{l.title}</span>
    </div>
  );
}
