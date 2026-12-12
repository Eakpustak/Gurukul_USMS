import {
  CONDUCT_LABEL,
  TC_PROMOTION_LABEL,
  dateInWords,
  formatPaise,
  type CertificateContent,
  type CertificateType,
} from '@usms/shared';
import { formatDate } from '../../lib/format';

const pronoun = (g: CertificateContent['gender']) =>
  g === 'male'
    ? { his: 'his', His: 'His', He: 'He', him: 'him', was: 'was' }
    : g === 'female'
      ? { his: 'her', His: 'Her', He: 'She', him: 'her', was: 'was' }
      : { his: 'their', His: 'Their', He: 'They', him: 'them', was: 'were' };

/** The certificate's body, as printed (certificates.md §3). */
export function certificateText(type: CertificateType, c: CertificateContent): string[] {
  const p = pronoun(c.gender);
  const who = c.parent
    ? `${c.studentName}, ${c.parent.relation} of ${c.parent.name}`
    : c.studentName;
  if (type === 'bonafide')
    return [
      `This is to certify that ${who}, admission no. ${c.admissionNo}, is a bonafide student of this school, studying in ${c.classLabel ?? '—'} in the academic year ${c.yearLabel}.`,
      `${p.He} ${p.was} admitted on ${formatDate(c.admittedOn)}, and ${p.his} date of birth as per the school's records is ${formatDate(c.dob)}.`,
      `This certificate is issued on request for ${c.purpose ? lowerFirst(c.purpose) : 'the purpose stated'}.`,
    ];
  if (type === 'fee' && c.fee) {
    const f = c.fee;
    return [
      `This is to certify that ${who}, admission no. ${c.admissionNo}${c.classLabel ? `, ${c.classLabel}` : ''}, paid the school the fees below in ${f.period.label} (${formatDate(f.period.from)} to ${formatDate(f.period.to)}).`,
      f.tuitionPaise
        ? `Of this, ${formatPaise(f.tuitionPaise)} is tuition fees.`
        : 'None of it is tuition fees.',
    ];
  }
  if (type === 'tc')
    return [
      `Transfer certificate for ${who}, admission no. ${c.admissionNo}, leaving on ${c.leftOn ? formatDate(c.leftOn) : '—'}${c.classLabel ? ` from ${c.classLabel}` : ''}.`,
    ];
  const until = c.leftOn ? `to ${formatDate(c.leftOn)}` : 'till date';
  return [
    `This is to certify that ${who}, admission no. ${c.admissionNo}, ${c.leftOn ? 'studied' : 'has been studying'} in this school from ${formatDate(c.admittedOn)} ${until}${c.classLabel ? `, ${c.leftOn ? 'last in' : 'now in'} ${c.classLabel}` : ''}. ${p.His} date of birth as per the school's records is ${formatDate(c.dob)}.`,
    `During this period ${p.his} conduct and character were ${c.conduct ? CONDUCT_LABEL[c.conduct].toLowerCase() : '—'}.${c.remark ? ` ${c.remark.replace(/\.?$/, '.')}` : ''}`,
    `We wish ${p.him} every success.`,
  ];
}

const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);

/**
 * A TC's numbered rows, as on the usual board form (certificates.md §13 (11)): what the app
 * filled in, what the office typed (the office's figure wins where both exist).
 */
export function tcRows(c: CertificateContent, issuedOn: string | null): Array<[string, string]> {
  const tc = c.tc;
  if (!tc) return [];
  const a = tc.auto;
  const d = tc.details;
  const dash = (v: string | null | undefined) => (v && v.trim() ? v : '—');
  const days = d?.workingDays ?? a.workingDays;
  const present = d?.daysPresent ?? a.daysPresent;
  return [
    ['Name of the pupil', c.studentName],
    ['Mother’s name', dash(a.mother)],
    // No father on file: the guardian named on the certificate, unless that is the mother.
    [
      'Father’s or guardian’s name',
      dash(a.father ?? (c.parent && c.parent.name !== a.mother ? c.parent.name : null)),
    ],
    ['Nationality', dash(d?.nationality)],
    ['Whether the pupil belongs to SC / ST / OBC', dash(a.category)],
    [
      'Date of first admission in the school, with class',
      `${formatDate(a.firstAdmission.date)}${a.firstAdmission.classLabel ? `, ${a.firstAdmission.classLabel}` : ''}`,
    ],
    [
      'Date of birth as in the admission register (in figures and words)',
      `${formatDate(c.dob)} (${dateInWords(c.dob)})`,
    ],
    ['Class in which the pupil last studied', dash(c.classLabel)],
    ['School / board exam last taken, with result', dash(d?.lastExam)],
    ['Whether failed; if so, once or twice in the same class', dash(d?.failed)],
    ['Subjects studied', a.subjects.length ? a.subjects.join(', ') : '—'],
    [
      'Whether qualified for promotion to a higher class',
      d
        ? `${TC_PROMOTION_LABEL[d.promotion]}${d.promotion === 'yes' && d.promotedTo ? `, to ${d.promotedTo}` : ''}`
        : '—',
    ],
    ['Month up to which school dues were paid', dash(d?.duesPaidUpTo ?? a.duesPaidUpTo)],
    ['Any fee concession availed', dash(d?.concession)],
    ['Total working days', days === null || days === undefined ? '—' : String(days)],
    [
      'Working days the pupil was present',
      present === null || present === undefined ? '—' : String(present),
    ],
    ['Whether NCC cadet / Scout / Guide (details)', dash(d?.ncc)],
    ['Games played or extra-curricular activities', dash(d?.games)],
    ['General conduct', c.conduct ? CONDUCT_LABEL[c.conduct] : '—'],
    ['Date the pupil left the school', c.leftOn ? formatDate(c.leftOn) : '—'],
    ['Date of application for the certificate', d ? formatDate(d.applicationDate) : '—'],
    ['Date of issue of the certificate', issuedOn ? formatDate(issuedOn) : '—'],
    ['Reason for leaving the school', dash(d?.reason)],
    ['Any other remarks', dash(c.remark)],
  ];
}
