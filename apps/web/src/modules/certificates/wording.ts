import { CONDUCT_LABEL, type CertificateContent, type CertificateType } from '@usms/shared';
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
  const until = c.leftOn ? `to ${formatDate(c.leftOn)}` : 'till date';
  return [
    `This is to certify that ${who}, admission no. ${c.admissionNo}, ${c.leftOn ? 'studied' : 'has been studying'} in this school from ${formatDate(c.admittedOn)} ${until}${c.classLabel ? `, ${c.leftOn ? 'last in' : 'now in'} ${c.classLabel}` : ''}. ${p.His} date of birth as per the school's records is ${formatDate(c.dob)}.`,
    `During this period ${p.his} conduct and character were ${c.conduct ? CONDUCT_LABEL[c.conduct].toLowerCase() : '—'}.${c.remark ? ` ${c.remark.replace(/\.?$/, '.')}` : ''}`,
    `We wish ${p.him} every success.`,
  ];
}

const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);
