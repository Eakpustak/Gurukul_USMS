import PDFDocument from 'pdfkit';
import type { MarkCode, ResultCell } from '@usms/shared';

/** Everything printed on one student's report card (exams slice 7, ADR-024). */
export interface ReportCard {
  school: {
    name: string;
    address: string | null;
    phone: string | null;
    affiliationNo: string | null;
    udiseCode: string | null;
    boardName: string | null;
  };
  /** PNG / JPG bytes, or null. */
  logo: Buffer | null;
  resultName: string;
  yearLabel: string;
  classLabel: string;
  sectionName: string;
  student: { name: string; admissionNo: string; rollNo: number | null };
  singleExam: boolean;
  subjects: Array<{ id: string; name: string }>;
  cells: ResultCell[];
  percent: number | null;
  grade: string | null;
  outcome: 'pass' | 'compartment' | 'fail' | 'pending' | null;
  failedSubjects: number;
  scaleName: string | null;
  /** Co-scholastic grades (slice 8); null = the class has no areas. Grade null = not graded. */
  cosch: Array<{ area: string; grade: string | null }> | null;
  /** Null = the school doesn't print rank (or the student has none). */
  rank: { rank: number; of: number } | null;
  /** Null = the school doesn't print attendance. */
  attendance: { attended: number; days: number; percent: number | null; to: string } | null;
  /** Undefined = the school doesn't print remarks; null = none written (blank box). */
  remark?: string | null;
  signature: 'lines' | 'image';
  signatureImage: Buffer | null;
  issuedOn: string;
}

const OUTCOME = {
  pass: 'Pass',
  compartment: 'Compartment',
  fail: 'Fail',
  pending: 'Marks pending',
} as const;
const CODE: Record<MarkCode, string> = { AB: 'Absent', ML: 'Medical', EX: 'Exempt' };
export const INK = '#1f2937';
export const MUTED = '#6b7280';
export const RULE = '#d1d5db';
export const SHADE = '#f3f4f6';

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ''));
const pct = (n: number | null) => (n === null ? '-' : `${num(n)} %`);
export const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/**
 * One A4 page per card; several cards make one PDF (a section's bulk print). Built-in Helvetica:
 * English only for now (Hindi / Odia need an embedded font with shaping, ADR-024).
 */
export function renderReportCards(cards: ReportCard[]): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 40,
    autoFirstPage: false,
    info: {
      Title: cards.length === 1 ? `Report card - ${cards[0]!.student.name}` : 'Report cards',
    },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  for (const c of cards) page(doc, c);
  doc.end();
  return done;
}

function page(doc: PDFKit.PDFDocument, c: ReportCard) {
  doc.addPage();
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const right = left + width;
  let y = doc.page.margins.top;

  // School header.
  const logoSize = 56;
  let textLeft = left;
  if (c.logo) {
    try {
      doc.image(c.logo, left, y, { fit: [logoSize, logoSize] });
      textLeft = left + logoSize + 12;
    } catch {
      // An unreadable image is left out rather than failing the card.
    }
  }
  const textWidth = right - textLeft;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(18);
  doc.text(c.school.name, textLeft, y, { width: textWidth });
  doc.font('Helvetica').fontSize(9).fillColor(MUTED);
  const lines = [
    c.school.address,
    c.school.phone ? `Phone ${c.school.phone}` : null,
    [
      c.school.boardName,
      c.school.affiliationNo ? `Affiliation no. ${c.school.affiliationNo}` : null,
      c.school.udiseCode ? `UDISE ${c.school.udiseCode}` : null,
    ]
      .filter(Boolean)
      .join(' · ') || null,
  ].filter((l): l is string => Boolean(l));
  for (const l of lines) doc.text(l, textLeft, doc.y + 1, { width: textWidth });
  y = Math.max(doc.y, y + (c.logo ? logoSize : 0)) + 10;
  doc.moveTo(left, y).lineTo(right, y).lineWidth(1).strokeColor(INK).stroke();
  y += 12;

  // Title.
  doc.font('Helvetica-Bold').fontSize(13).fillColor(INK);
  doc.text('REPORT CARD', left, y, { width, align: 'center', characterSpacing: 1 });
  doc.font('Helvetica').fontSize(10).fillColor(MUTED);
  doc.text(`${c.resultName} · ${c.yearLabel}`, left, doc.y + 2, { width, align: 'center' });
  y = doc.y + 12;

  // Student.
  const facts: Array<[string, string]> = [
    ['Name', c.student.name],
    ['Admission no.', c.student.admissionNo],
    ['Class', `${c.classLabel.replace(/^Class /, '')} - ${c.sectionName}`],
    ['Roll no.', c.student.rollNo === null ? '-' : String(c.student.rollNo)],
  ];
  if (c.rank) facts.push(['Rank in section', `${c.rank.rank} of ${c.rank.of}`]);
  const colW = width / 2;
  const rows = Math.ceil(facts.length / 2);
  doc
    .rect(left, y, width, rows * 18 + 10)
    .fillColor(SHADE)
    .fill();
  facts.forEach(([k, v], i) => {
    const x = left + 10 + (i % 2) * colW;
    const ry = y + 7 + Math.floor(i / 2) * 18;
    doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(k, x, ry, { width: 90 });
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(INK)
      .text(v, x + 92, ry - 1, { width: colW - 110, ellipsis: true, lineBreak: false });
  });
  y += rows * 18 + 22;

  // Subjects.
  const cols = c.singleExam
    ? [
        { h: 'Subject', w: 0.5, a: 'left' as const },
        { h: 'Marks', w: 0.2, a: 'right' as const },
        { h: 'Out of', w: 0.15, a: 'right' as const },
        { h: 'Grade', w: 0.15, a: 'center' as const },
      ]
    : [
        { h: 'Subject', w: 0.6, a: 'left' as const },
        { h: 'Score', w: 0.25, a: 'right' as const },
        { h: 'Grade', w: 0.15, a: 'center' as const },
      ];
  const rowH = 20;
  const drawRow = (vals: string[], opts: { bold?: boolean; fill?: string; red?: boolean[] }) => {
    if (opts.fill) doc.rect(left, y, width, rowH).fillColor(opts.fill).fill();
    let x = left;
    vals.forEach((v, i) => {
      const w = cols[i]!.w * width;
      doc
        .font(opts.bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(10)
        .fillColor(opts.red?.[i] ? '#b91c1c' : INK)
        .text(v, x + 8, y + 6, {
          width: w - 16,
          align: cols[i]!.a,
          lineBreak: false,
          ellipsis: true,
        });
      x += w;
    });
    y += rowH;
    doc.moveTo(left, y).lineTo(right, y).lineWidth(0.5).strokeColor(RULE).stroke();
  };
  drawRow(
    cols.map((x) => x.h),
    { bold: true, fill: SHADE },
  );
  const usedCodes = new Set<MarkCode>();
  for (const s of c.subjects) {
    const cell = c.cells.find((x) => x.subjectId === s.id);
    if (cell?.code) usedCodes.add(cell.code);
    const grade = cell?.grade ?? '-';
    const failed = Boolean(cell?.failed);
    if (c.singleExam) {
      const marks = cell?.code ?? (cell?.marks === null || !cell ? '-' : num(cell.marks));
      drawRow(
        [s.name, String(marks), cell?.maxMarks === null || !cell ? '-' : num(cell.maxMarks), grade],
        { red: [false, failed, false, failed] },
      );
    } else {
      drawRow(
        [
          s.name,
          cell?.code && cell.percent === null ? cell.code : pct(cell?.percent ?? null),
          grade,
        ],
        {
          red: [false, failed, failed],
        },
      );
    }
  }

  // Overall.
  y += 10;
  const overall: Array<[string, string]> = [
    ['Overall', pct(c.percent)],
    ['Grade', c.grade ?? '-'],
    ['Result', c.outcome ? OUTCOME[c.outcome] : '-'],
  ];
  const ow = width / 3;
  doc.rect(left, y, width, 38).lineWidth(1).strokeColor(INK).stroke();
  overall.forEach(([k, v], i) => {
    const x = left + i * ow;
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(MUTED)
      .text(k.toUpperCase(), x, y + 6, {
        width: ow,
        align: 'center',
      });
    doc
      .font('Helvetica-Bold')
      .fontSize(13)
      .fillColor(i === 2 && (c.outcome === 'fail' || c.outcome === 'compartment') ? '#b91c1c' : INK)
      .text(v, x, y + 18, { width: ow, align: 'center' });
  });
  y += 46;
  const notes: string[] = [];
  if (c.failedSubjects > 0)
    notes.push(
      `${c.failedSubjects} ${c.failedSubjects === 1 ? 'subject' : 'subjects'} below the pass mark (in red).`,
    );
  if (c.scaleName) notes.push(`Grades: ${c.scaleName}.`);
  if (usedCodes.size)
    notes.push([...usedCodes].map((k) => `${k} ${CODE[k].toLowerCase()}`).join(', ') + '.');
  if (notes.length) {
    doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(notes.join(' '), left, y, { width });
    y = doc.y + 10;
  }

  // Co-scholastic areas: two columns of Area | Grade.
  if (c.cosch?.length) {
    doc.font('Helvetica-Bold').fontSize(10).fillColor(INK).text('Co-scholastic areas', left, y);
    y = doc.y + 4;
    const half = Math.ceil(c.cosch.length / 2);
    const colW2 = (width - 12) / 2;
    const h = 18;
    c.cosch.forEach((x, i) => {
      const col = i < half ? 0 : 1;
      const row = col ? i - half : i;
      const cx = left + col * (colW2 + 12);
      const cy = y + row * h;
      doc
        .moveTo(cx, cy + h)
        .lineTo(cx + colW2, cy + h)
        .lineWidth(0.5)
        .strokeColor(RULE)
        .stroke();
      doc
        .font('Helvetica')
        .fontSize(10)
        .fillColor(INK)
        .text(x.area, cx + 4, cy + 4, { width: colW2 - 50, lineBreak: false, ellipsis: true });
      doc
        .font('Helvetica-Bold')
        .text(x.grade ?? '-', cx + colW2 - 44, cy + 4, { width: 40, align: 'center' });
    });
    y += half * h + 12;
  }

  // Attendance.
  if (c.attendance) {
    const a = c.attendance;
    doc.font('Helvetica-Bold').fontSize(10).fillColor(INK).text('Attendance', left, y);
    doc
      .font('Helvetica')
      .fontSize(10)
      .text(
        a.days
          ? `${num(a.attended)} of ${a.days} days (${pct(a.percent)}) up to ${fmtDate(a.to)}`
          : 'Not marked yet.',
        left + 90,
        y,
        { width: width - 90 },
      );
    y = doc.y + 12;
  }

  // Remarks.
  if (c.remark !== undefined) {
    doc.font('Helvetica-Bold').fontSize(10).fillColor(INK).text("Class teacher's remarks", left, y);
    y = doc.y + 4;
    const boxH = 52;
    doc.rect(left, y, width, boxH).lineWidth(0.5).strokeColor(RULE).stroke();
    if (c.remark)
      doc
        .font('Helvetica')
        .fontSize(10)
        .fillColor(INK)
        .text(c.remark, left + 8, y + 7, { width: width - 16, height: boxH - 10, ellipsis: true });
    y += boxH + 12;
  }

  // Signatures at the foot of the page.
  const footY = doc.page.height - doc.page.margins.bottom - 46;
  const sw = width / 3;
  ['Class teacher', 'Principal', 'Parent / guardian'].forEach((label, i) => {
    const x = left + i * sw + 10;
    const lineW = sw - 20;
    if (i === 1 && c.signature === 'image' && c.signatureImage) {
      try {
        doc.image(c.signatureImage, x + lineW / 2 - 50, footY - 34, {
          fit: [100, 32],
          align: 'center',
        });
      } catch {
        // Unreadable signature image: the line stays blank.
      }
    }
    doc
      .moveTo(x, footY)
      .lineTo(x + lineW, footY)
      .lineWidth(0.75)
      .strokeColor(INK)
      .stroke();
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor(MUTED)
      .text(label, x, footY + 4, { width: lineW, align: 'center' });
  });
  doc
    .font('Helvetica')
    .fontSize(8)
    .fillColor(MUTED)
    .text(`Issued ${fmtDate(c.issuedOn)}`, left, footY + 30, { width, align: 'center' });
}
