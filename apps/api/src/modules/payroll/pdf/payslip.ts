import PDFDocument from 'pdfkit';
import type { PayRunItem } from '@usms/shared';

/** One person's payslip for a month (payroll slice 3, ADR-024 pdfkit). */
export interface Payslip {
  school: { name: string; address: string | null; phone: string | null };
  /** PNG / JPG bytes. */
  logo: Buffer | null;
  /** e.g. "December 2026". */
  monthLabel: string;
  staff: { name: string; designation: string; employeeCode: string };
  daysInMonth: number;
  unpaidHalves: number;
  items: PayRunItem[];
  grossPaise: number;
  lwpPaise: number;
  earnedPaise: number;
  pfPaise: number;
  esiPaise: number;
  ptPaise: number;
  tdsPaise: number;
  deductionsPaise: number;
  netPaise: number;
  pfEmployerPaise: number;
  esiEmployerPaise: number;
  approvedOn: string | null;
}

const INK = '#1f2937';
const MUTED = '#6b7280';
const RULE = '#d1d5db';
const SHADE = '#f3f4f6';

/** Built-in Helvetica has no ₹ sign: "Rs. 1,23,456.00". */
export const rs = (paise: number) =>
  `Rs. ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const days = (halves: number) => (halves % 2 ? `${(halves - 1) / 2}½` : String(halves / 2));

/** Payslips, one to an A4 page. English only for now (ADR-024). */
export function renderPayslips(slips: Payslip[]): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 48,
    autoFirstPage: false,
    info: {
      Title:
        slips.length === 1
          ? `Payslip - ${slips[0]!.staff.name} - ${slips[0]!.monthLabel}`
          : `Payslips - ${slips[0]?.monthLabel ?? ''}`,
    },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  for (const p of slips) {
    doc.addPage();
    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    const headY = doc.y;
    const size = 44;
    // Centred between equal side gaps, so a long school name never runs into the logo.
    const gap = p.logo ? size + 8 : 0;
    const centred = { align: 'center' as const, width: width - gap * 2 };
    if (p.logo) {
      try {
        doc.image(p.logo, left, headY, { fit: [size, size] });
      } catch {
        // A damaged image never stops a payslip.
      }
    }
    doc
      .fillColor(INK)
      .font('Helvetica-Bold')
      .fontSize(16)
      .text(p.school.name, left + gap, headY, centred);
    const contact = [p.school.address, p.school.phone].filter(Boolean).join(' · ');
    if (contact)
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor(MUTED)
        .text(contact, left + gap, doc.y, centred);
    doc.moveDown(0.6);
    doc
      .font('Helvetica-Bold')
      .fontSize(12)
      .fillColor(INK)
      .text(`Payslip for ${p.monthLabel}`, left + gap, doc.y, centred);
    doc.moveDown(0.8);

    // Who
    const y0 = doc.y;
    const info: Array<[string, string]> = [
      ['Name', p.staff.name],
      ['Designation', p.staff.designation],
      ['Employee code', p.staff.employeeCode || '-'],
      ['Days in month', String(p.daysInMonth)],
      ['Days without pay', days(p.unpaidHalves)],
      ['Days paid', days(p.daysInMonth * 2 - p.unpaidHalves)],
    ];
    info.forEach(([k, v], i) => {
      const x = left + (i % 2) * (width / 2);
      const y = y0 + Math.floor(i / 2) * 16;
      doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(k, x, y, { width: 90 });
      doc
        .font('Helvetica-Bold')
        .fillColor(INK)
        .text(v, x + 92, y, { width: width / 2 - 96 });
    });
    doc.y = y0 + Math.ceil(info.length / 2) * 16 + 12;

    // Earnings | deductions side by side
    const earn: Array<[string, number]> = p.items
      .filter((i) => i.kind === 'earning')
      .map((i) => [i.name, i.paidPaise]);
    const ded: Array<[string, number]> = [
      ...p.items
        .filter((i) => i.kind === 'deduction')
        .map((i): [string, number] => [i.name, i.paidPaise]),
      ...(
        [
          ['Provident Fund', p.pfPaise],
          ['ESI', p.esiPaise],
          ['Professional Tax', p.ptPaise],
          ['Income tax (TDS)', p.tdsPaise],
        ] as Array<[string, number]>
      ).filter(([, v]) => v > 0),
    ];
    const colW = (width - 12) / 2;
    const head = (x: number, t: string) => {
      doc.rect(x, doc.y, colW, 18).fill(SHADE);
      doc
        .fillColor(INK)
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(t, x + 6, doc.y + 5, { width: colW - 12, lineBreak: false });
    };
    const top = doc.y;
    head(left, 'Earnings');
    doc.y = top;
    head(left + colW + 12, 'Deductions');
    let y = top + 22;
    const rows = Math.max(earn.length, ded.length);
    for (let i = 0; i < rows; i++) {
      for (const [col, list] of [
        [0, earn],
        [1, ded],
      ] as const) {
        const r = list[i];
        if (!r) continue;
        const x = left + col * (colW + 12);
        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor(INK)
          .text(r[0], x + 6, y, { width: colW - 110 });
        doc.text(rs(r[1]), x + colW - 104, y, { width: 98, align: 'right' });
      }
      y += 15;
    }
    doc
      .moveTo(left, y + 2)
      .lineTo(left + width, y + 2)
      .lineWidth(0.5)
      .strokeColor(RULE)
      .stroke();
    y += 8;
    doc.font('Helvetica-Bold').fontSize(9).fillColor(INK);
    doc.text('Earned', left + 6, y, { width: colW - 110 });
    doc.text(rs(p.earnedPaise), left + colW - 104, y, { width: 98, align: 'right' });
    doc.text('Total deductions', left + colW + 18, y, { width: colW - 110 });
    doc.text(rs(p.deductionsPaise), left + 2 * colW + 12 - 104, y, { width: 98, align: 'right' });
    y += 24;

    doc.rect(left, y, width, 26).fill(SHADE);
    doc
      .fillColor(INK)
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(`Net pay  ${rs(p.netPaise)}`, left + 8, y + 8, { width: width - 16, align: 'right' });
    y += 36;
    doc.font('Helvetica').fontSize(8).fillColor(MUTED);
    const notes = [
      p.lwpPaise
        ? `Monthly gross ${rs(p.grossPaise)}; ${rs(p.lwpPaise)} cut for days without pay.`
        : null,
      p.pfEmployerPaise || p.esiEmployerPaise
        ? `The school also pays ${[
            p.pfEmployerPaise ? `PF ${rs(p.pfEmployerPaise)}` : null,
            p.esiEmployerPaise ? `ESI ${rs(p.esiEmployerPaise)}` : null,
          ]
            .filter(Boolean)
            .join(' and ')} for you.`
        : null,
      p.approvedOn ? `Approved on ${p.approvedOn}. Computer generated; no signature needed.` : null,
    ].filter(Boolean);
    doc.text(notes.join('\n'), left, y, { width });
  }
  doc.end();
  return done;
}
