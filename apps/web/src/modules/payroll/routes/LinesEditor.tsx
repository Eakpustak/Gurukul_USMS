import {
  formatPaise,
  parseRupees,
  payStatutory,
  payTotals,
  type PayHead,
  type PayLineInput,
  type PayStatutory,
  type PayStatutoryFlags,
} from '@usms/shared';
import { Input, cn } from '@usms/ui';

/** What is typed per head: rupees for a fixed head, a % for a % of Basic head. */
export type LineText = Record<string, string>;

/** From saved lines to the editor's text. */
export function textOf(
  lines: Array<{ headId: string; amountPaise: number | null; percentBp: number | null }>,
): LineText {
  return Object.fromEntries(
    lines.map((l) => [
      l.headId,
      l.amountPaise != null ? String(l.amountPaise / 100) : String((l.percentBp ?? 0) / 100),
    ]),
  );
}

const percentBp = (s: string) => {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(s.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
};

/** The editor's text as lines; empty boxes are left out. `error` names the first bad box. */
export function linesOf(heads: PayHead[], text: LineText) {
  const lines: PayLineInput[] = [];
  for (const h of heads) {
    const s = (text[h.id] ?? '').trim();
    if (!s) continue;
    if (h.calc === 'fixed') {
      const p = parseRupees(s);
      if (p == null) return { lines, error: `${h.name}: enter an amount in ₹` };
      lines.push({ headId: h.id, amountPaise: p, percentBp: null });
    } else {
      const bp = percentBp(s);
      if (bp == null || bp < 1 || bp > 10_000)
        return { lines, error: `${h.name}: enter a % between 0.01 and 100` };
      lines.push({ headId: h.id, amountPaise: null, percentBp: bp });
    }
  }
  return { lines, error: null as string | null };
}

/** Earnings and deductions with a box per head, worked out on Basic as you type. */
export function LinesEditor({
  heads,
  value,
  onChange,
  statutory,
  flags = { pf: true, esi: true, pt: true },
}: {
  heads: PayHead[];
  value: LineText;
  onChange: (v: LineText) => void;
  /** The school's PF / ESI / PT, taken off in the preview. */
  statutory?: PayStatutory;
  flags?: PayStatutoryFlags;
}) {
  const shown = heads.filter((h) => h.active || (value[h.id] ?? '').trim());
  const { lines } = linesOf(shown, value);
  const byId = new Map(heads.map((h) => [h.id, h]));
  const w = payTotals(
    lines.map((l) => {
      const h = byId.get(l.headId)!;
      return {
        headId: l.headId,
        kind: h.kind,
        isBasic: h.isBasic,
        amountPaise: l.amountPaise ?? null,
        percentBp: l.percentBp ?? null,
      };
    }),
  );
  const worked = new Map(w.lines.map((l) => [l.headId, l.valuePaise]));
  const st = statutory ? payStatutory(w, statutory, flags) : null;
  const taken = st
    ? (
        [
          ['PF', st.pfPaise],
          ['ESI', st.esiPaise],
          ['Professional Tax', st.ptPaise],
        ] as const
      ).filter(([, v]) => v > 0)
    : [];
  const deductions = w.deductionsPaise + taken.reduce((n, [, v]) => n + v, 0);
  const group = (kind: PayHead['kind'], title: string) => {
    const hs = shown.filter((h) => h.kind === kind);
    if (!hs.length) return null;
    return (
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-xs font-medium tracking-wide text-muted uppercase">
          {title}
        </legend>
        {hs.map((h) => (
          <div key={h.id} className="grid grid-cols-[1fr_7.5rem_5.5rem] items-center gap-2">
            <label htmlFor={`pay-${h.id}`} className="text-sm">
              {h.name}
              {h.calc === 'percent' ? <span className="text-muted"> · % of Basic</span> : null}
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-muted">
                {h.calc === 'fixed' ? '₹' : '%'}
              </span>
              <Input
                id={`pay-${h.id}`}
                inputMode="decimal"
                className="pl-7 text-right tabular-nums"
                value={value[h.id] ?? ''}
                placeholder={h.isBasic ? 'Needed' : ''}
                onChange={(e) => onChange({ ...value, [h.id]: e.target.value })}
              />
            </div>
            <span className="text-right text-sm text-muted tabular-nums">
              {worked.has(h.id) ? formatPaise(worked.get(h.id)!) : '—'}
            </span>
          </div>
        ))}
      </fieldset>
    );
  };
  return (
    <div className="flex flex-col gap-4">
      {group('earning', 'Earnings')}
      {group('deduction', 'Deductions')}
      {taken.length ? (
        <p className="text-sm text-muted">
          Also taken off: {taken.map(([k, v]) => `${k} ${formatPaise(v)}`).join(' · ')}
          {st && (st.pfEmployerPaise || st.esiEmployerPaise)
            ? `. The school pays ${[
                st.pfEmployerPaise ? `PF ${formatPaise(st.pfEmployerPaise)}` : null,
                st.esiEmployerPaise ? `ESI ${formatPaise(st.esiEmployerPaise)}` : null,
              ]
                .filter(Boolean)
                .join(' and ')} on top.`
            : '.'}
        </p>
      ) : null}
      <dl className="grid grid-cols-3 gap-2 rounded-lg border border-border p-3 text-sm">
        {(
          [
            ['Gross', w.grossPaise],
            ['Deductions', deductions],
            ['Net', w.grossPaise - deductions],
          ] as const
        ).map(([k, v]) => (
          <div key={k}>
            <dt className="text-muted">{k}</dt>
            <dd className={cn('tabular-nums', k === 'Net' && 'font-semibold')}>{formatPaise(v)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
