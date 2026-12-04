import PDFDocument from 'pdfkit';
import { INK, MUTED, RULE, SHADE, fmtDate, type ReportCard } from './report-card.js';

export interface HallTicket {
  school: ReportCard['school'];
  /** PNG / JPG bytes, or null. */
  logo: Buffer | null;
  examName: string;
  yearLabel: string;
  /** First and last paper of the student's class (YYYY-MM-DD). */
  firstPaperOn: string;
  lastPaperOn: string;
  classLabel: string;
  sectionName: string;
  student: { name: string; admissionNo: string; rollNo: number | null };
  /** The student's photo (PNG / JPG), or null for a box to paste one in. */
  photo: Buffer | null;
  instructions: string | null;
  signature: 'lines' | 'image';
  signatureImage: Buffer | null;
  issuedOn: string;
}

const PER_PAGE = 2;
const GAP = 24;

/**
 * Hall tickets (exams slice 9): two to an A4 page with a cut line between, so a section prints on
 * half the paper. Built-in Helvetica: English only for now (ADR-024).
 */
export function renderHallTickets(tickets: HallTicket[]): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 32,
    autoFirstPage: false,
    info: {
      Title: tickets.length === 1 ? `Hall ticket - ${tickets[0]!.student.name}` : 'Hall tickets',
    },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  tickets.forEach((t, i) => {
    const slot = i % PER_PAGE;
    if (!slot) doc.addPage();
    const m = doc.page.margins;
    const h = (doc.page.height - m.top - m.bottom - GAP) / PER_PAGE;
    const top = m.top + slot * (h + GAP);
    if (slot) {
      const cy = top - GAP / 2;
      doc
        .moveTo(m.left, cy)
        .lineTo(doc.page.width - m.right, cy)
        .dash(4, { space: 4 })
        .lineWidth(0.5)
        .strokeColor(MUTED)
        .stroke()
        .undash();
    }
    ticket(doc, t, top, h);
  });
  doc.end();
  return done;
}

const tryImage = (
  doc: PDFKit.PDFDocument,
  img: Buffer,
  x: number,
  y: number,
  opts: PDFKit.Mixins.ImageOption,
) => {
  try {
    doc.image(img, x, y, opts);
    return true;
  } catch {
    // An unreadable image is left out rather than failing the ticket.
    return false;
  }
};

function ticket(doc: PDFKit.PDFDocument, t: HallTicket, top: number, h: number) {
  const pad = 14;
  const outerLeft = doc.page.margins.left;
  const outerW = doc.page.width - outerLeft - doc.page.margins.right;
  doc.rect(outerLeft, top, outerW, h).lineWidth(1).strokeColor(INK).stroke();
  const left = outerLeft + pad;
  const width = outerW - pad * 2;
  const right = left + width;
  const bottom = top + h - pad;
  let y = top + pad;

  // School.
  const logoSize = 40;
  let textLeft = left;
  if (t.logo && tryImage(doc, t.logo, left, y, { fit: [logoSize, logoSize] }))
    textLeft = left + logoSize + 10;
  doc.font('Helvetica-Bold').fontSize(14).fillColor(INK);
  doc.text(t.school.name, textLeft, y, {
    width: right - textLeft,
    lineBreak: false,
    ellipsis: true,
  });
  const sub = [t.school.address, t.school.phone ? `Phone ${t.school.phone}` : null]
    .filter(Boolean)
    .join(' · ');
  if (sub)
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(MUTED)
      .text(sub, textLeft, doc.y + 2, {
        width: right - textLeft,
        lineBreak: false,
        ellipsis: true,
      });
  y = Math.max(doc.y, y + (textLeft > left ? logoSize : 0)) + 8;
  doc.moveTo(left, y).lineTo(right, y).lineWidth(0.75).strokeColor(INK).stroke();
  y += 8;

  // Title.
  doc.font('Helvetica-Bold').fontSize(12).fillColor(INK);
  doc.text('HALL TICKET', left, y, { width, align: 'center', characterSpacing: 1 });
  doc.font('Helvetica').fontSize(9).fillColor(MUTED);
  const dates =
    t.firstPaperOn === t.lastPaperOn
      ? fmtDate(t.firstPaperOn)
      : `${fmtDate(t.firstPaperOn)} to ${fmtDate(t.lastPaperOn)}`;
  doc.text(`${t.examName} · ${t.yearLabel} · ${dates}`, left, doc.y + 2, {
    width,
    align: 'center',
  });
  y = doc.y + 10;

  // Student facts beside the photo.
  const photoW = 76;
  const photoH = 92;
  const photoX = right - photoW;
  const factsW = photoX - left - 12;
  const facts: Array<[string, string]> = [
    ['Name', t.student.name],
    ['Admission no.', t.student.admissionNo],
    ['Class', `${t.classLabel.replace(/^Class /, '')} - ${t.sectionName}`],
    ['Roll no.', t.student.rollNo === null ? '-' : String(t.student.rollNo)],
  ];
  doc.rect(left, y, factsW, photoH).fillColor(SHADE).fill();
  facts.forEach(([k, v], i) => {
    const ry = y + 10 + i * 20;
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor(MUTED)
      .text(k, left + 10, ry, { width: 84 });
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(INK)
      .text(v, left + 96, ry - 1, { width: factsW - 106, lineBreak: false, ellipsis: true });
  });
  doc.rect(photoX, y, photoW, photoH).lineWidth(0.75).strokeColor(RULE).stroke();
  if (
    !t.photo ||
    !tryImage(doc, t.photo, photoX + 2, y + 2, {
      fit: [photoW - 4, photoH - 4],
      align: 'center',
      valign: 'center',
    })
  )
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(MUTED)
      .text('Paste photo', photoX, y + photoH / 2 - 4, { width: photoW, align: 'center' });
  y += photoH + 10;

  // Signatures at the foot; instructions fill what's between.
  const footY = bottom - 14;
  if (t.instructions) {
    doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text('Instructions', left, y);
    y = doc.y + 3;
    const room = footY - 40 - y;
    if (room > 12)
      doc.font('Helvetica').fontSize(8).fillColor(INK).text(t.instructions, left, y, {
        width,
        height: room,
        ellipsis: true,
      });
  }

  const sw = width / 2;
  (['Student', 'Principal'] as const).forEach((label, i) => {
    const lineW = sw - 40;
    const x = left + i * sw + (i ? 40 : 0);
    if (label === 'Principal' && t.signature === 'image' && t.signatureImage)
      tryImage(doc, t.signatureImage, x + lineW / 2 - 45, footY - 30, {
        fit: [90, 28],
        align: 'center',
      });
    doc
      .moveTo(x, footY)
      .lineTo(x + lineW, footY)
      .lineWidth(0.75)
      .strokeColor(INK)
      .stroke();
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(MUTED)
      .text(label, x, footY + 3, { width: lineW, align: 'center' });
  });
  doc
    .font('Helvetica')
    .fontSize(7)
    .fillColor(MUTED)
    .text(`Issued ${fmtDate(t.issuedOn)}`, left, footY + 3, { width, align: 'center' });
}
