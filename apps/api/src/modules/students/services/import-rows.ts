/**
 * Spreadsheet row → admission. Pure functions (no DB), unit-tested in import-rows.test.ts.
 * Messages never echo cell values back (error reports must not leak personal data).
 */
import {
  AdmissionSchema,
  STUDENT_COLUMNS,
  type Admission,
  type AdmissionData,
  type ImportIssue,
  type Relation,
  type Stream,
} from '@usms/shared';

export type RawRow = Record<string, string | undefined>;

export interface YearClass {
  id: string;
  name: string;
  stream: string | null;
  label: string;
  sections: Array<{ id: string; name: string }>;
}

const HEADER = Object.fromEntries(STUDENT_COLUMNS.map((c) => [c.key, c.header]));
const issue = (row: number, key: string | null, code: string, message: string): ImportIssue => ({
  row,
  column: key ? (HEADER[key] ?? key) : null,
  code,
  message,
});

const clean = (v: string | undefined) => {
  const t = (v ?? '').replace(/\s+/g, ' ').trim();
  return t === '' ? undefined : t;
};

/** Day-first Indian dates, or ISO. Returns YYYY-MM-DD or null if it isn't a real date. */
export function parseDate(v: string): string | null {
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(v)))
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

const GENDER: Record<string, 'male' | 'female' | 'other'> = {
  m: 'male',
  male: 'male',
  boy: 'male',
  f: 'female',
  female: 'female',
  girl: 'female',
  o: 'other',
  other: 'other',
};
const RELATION: Record<string, Relation> = {
  father: 'father',
  f: 'father',
  dad: 'father',
  papa: 'father',
  mother: 'mother',
  m: 'mother',
  mom: 'mother',
  mummy: 'mother',
  guardian: 'guardian',
  grandfather: 'grandparent',
  grandmother: 'grandparent',
  grandparent: 'grandparent',
  other: 'other',
};
const STREAM: Record<string, Stream> = {
  science: 'science',
  sci: 'science',
  commerce: 'commerce',
  com: 'commerce',
  arts: 'arts',
  art: 'arts',
  humanities: 'arts',
};
const CATEGORY: Record<string, string> = {
  general: 'general',
  gen: 'general',
  ur: 'general',
  obc: 'obc',
  sc: 'sc',
  st: 'st',
  ews: 'ews',
};
const word = (v: string) => v.toLowerCase().replace(/[^a-z]/g, '');

/** "Class 8" / "Std. 8" / "8th" / "LKG" → the name stored on the class. */
const className = (v: string) =>
  v
    .replace(/^(class|std\.?|standard|grade)\s*/i, '')
    .replace(/^(\d{1,2})(st|nd|rd|th)$/i, '$1')
    .trim()
    .toLowerCase();

/** "o +ve" → "O+", "B negative" → "B-". */
const bloodGroup = (v: string) =>
  v
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/(\+VE|POSITIVE|POS)$/, '+')
    .replace(/(-VE|NEGATIVE|NEG)$/, '-');

/** Which template column an AdmissionSchema issue path belongs to. */
const PATH_TO_KEY: Record<string, string> = {
  admissionNo: 'admission_no',
  admittedOn: 'admitted_on',
  'student.firstName': 'first_name',
  'student.middleName': 'middle_name',
  'student.lastName': 'last_name',
  'student.gender': 'gender',
  'student.dob': 'dob',
  'student.bloodGroup': 'blood_group',
  'student.category': 'category',
  'student.aadhaarLast4': 'aadhaar_last4',
  'student.apaarId': 'apaar_id',
  'student.udisePen': 'udise_pen',
  'student.address': 'address',
  'student.previousSchool': 'previous_school',
  'enrollment.sectionId': 'section',
  'enrollment.rollNo': 'roll_no',
};
const keyForPath = (path: string) => {
  if (PATH_TO_KEY[path]) return PATH_TO_KEY[path];
  const g = /^guardians\.(\d+)\.(\w+)$/.exec(path);
  if (g) {
    const prefix = g[1] === '0' ? 'guardian' : 'guardian2';
    const field = { name: 'name', phone: 'phone', email: 'email', relation: 'relation' }[g[2]!];
    return field ? `${prefix}_${field}` : prefix + '_name';
  }
  return null;
};

export interface ParsedRow {
  row: number;
  /** Validated admission, or null when the row has issues. */
  admission: AdmissionData | null;
  /** For previews: what we could read even if the row has errors. */
  admissionNo: string | null;
  name: string | null;
  placement: string | null;
  issues: ImportIssue[];
}

/** Turns one spreadsheet row into an admission (or issues). `row` is the 1-based sheet row. */
export function parseStudentRow(row: number, raw: RawRow, classes: YearClass[]): ParsedRow {
  const v = (k: string) => clean(raw[k]);
  const issues: ImportIssue[] = [];
  const name =
    [v('first_name'), v('middle_name'), v('last_name')].filter(Boolean).join(' ') || null;

  for (const c of STUDENT_COLUMNS) {
    if (c.required && !v(c.key))
      issues.push(issue(row, c.key, 'required', `${c.header} is required`));
  }

  const genderRaw = v('gender');
  const gender = genderRaw ? GENDER[word(genderRaw)] : undefined;
  if (genderRaw && !gender)
    issues.push(issue(row, 'gender', 'invalid', 'Use Male, Female or Other'));

  const date = (key: string) => {
    const s = v(key);
    if (!s) return undefined;
    const d = parseDate(s);
    if (!d) issues.push(issue(row, key, 'invalid_date', 'Use DD-MM-YYYY'));
    return d ?? undefined;
  };
  const dob = date('dob');
  const admittedOn = date('admitted_on');

  const rel = (key: string, fallback?: Relation) => {
    const s = v(key);
    if (!s) return fallback;
    const r = RELATION[word(s)];
    if (!r)
      issues.push(issue(row, key, 'invalid', 'Use Father, Mother, Guardian, Grandparent or Other'));
    return r;
  };

  // Class + stream + section → section id in the current year.
  let sectionId: string | undefined;
  let placement: string | null = null;
  const clsRaw = v('class');
  const streamRaw = v('stream');
  const stream = streamRaw ? STREAM[word(streamRaw)] : null;
  if (streamRaw && !stream)
    issues.push(issue(row, 'stream', 'invalid', 'Use Science, Commerce or Arts'));
  if (clsRaw) {
    const wanted = className(clsRaw);
    const candidates = classes.filter((c) => c.name.toLowerCase() === wanted);
    const cls = candidates.find((c) => c.stream === (stream ?? null));
    if (!candidates.length) {
      issues.push(
        issue(row, 'class', 'unknown_class', "This class isn't set up for the current year"),
      );
    } else if (!cls) {
      issues.push(
        issue(
          row,
          'stream',
          stream ? 'unknown_stream' : 'stream_required',
          stream
            ? "This class doesn't have that stream"
            : 'This class is split by stream: fill the Stream column',
        ),
      );
    } else {
      const secRaw = v('section');
      const sec = secRaw ? cls.sections.find((s) => s.name === secRaw.toUpperCase()) : undefined;
      if (secRaw && !sec)
        issues.push(issue(row, 'section', 'unknown_section', `${cls.label} has no such section`));
      if (sec) {
        sectionId = sec.id;
        placement = `${cls.label}-${sec.name}`;
      }
    }
  }

  const rollRaw = v('roll_no');
  const rollNo = rollRaw && /^\d+$/.test(rollRaw) ? Number(rollRaw) : undefined;
  if (rollRaw && rollNo === undefined)
    issues.push(issue(row, 'roll_no', 'invalid', 'Use a whole number'));

  const categoryRaw = v('category');
  const category = categoryRaw ? CATEGORY[word(categoryRaw)] : undefined;
  if (categoryRaw && !category)
    issues.push(issue(row, 'category', 'invalid', 'Use General, OBC, SC, ST or EWS'));

  const guardians: Admission['guardians'] = [];
  const g1Relation = rel('guardian_relation');
  guardians.push({
    name: v('guardian_name') ?? '',
    phone: v('guardian_phone') ?? '',
    email: v('guardian_email') ?? '',
    relation: g1Relation ?? 'guardian',
    isPrimary: true,
  });
  if (v('guardian2_name') || v('guardian2_phone')) {
    guardians.push({
      name: v('guardian2_name') ?? '',
      phone: v('guardian2_phone') ?? '',
      email: v('guardian2_email') ?? '',
      relation: rel('guardian2_relation', 'mother') ?? 'mother',
      isPrimary: false,
    });
  }

  const admission: Admission = {
    admissionNo: v('admission_no') ?? '',
    admittedOn,
    student: {
      firstName: v('first_name') ?? '',
      middleName: v('middle_name') ?? '',
      lastName: v('last_name') ?? '',
      gender: gender ?? ('' as never),
      dob: dob ?? '',
      bloodGroup: (v('blood_group') ? bloodGroup(v('blood_group')!) : '') as never,
      category: (category ?? '') as never,
      aadhaarLast4: v('aadhaar_last4')?.replace(/\s/g, '') ?? '',
      apaarId: v('apaar_id')?.replace(/\s/g, '') ?? '',
      udisePen: v('udise_pen')?.replace(/\s/g, '') ?? '',
      address: v('address') ?? '',
      previousSchool: v('previous_school') ?? '',
    },
    guardians,
    enrollment: { sectionId: sectionId ?? '', rollNo: rollNo ?? null },
  };

  // The admission schema is the source of truth for field rules (same as the wizard).
  const parsed = AdmissionSchema.safeParse(admission);
  if (!parsed.success) {
    for (const i of parsed.error.issues) {
      const key = keyForPath(i.path.map(String).join('.'));
      // Already reported more precisely above (required / unparseable / unknown class).
      if (key && issues.some((x) => x.column === (HEADER[key] ?? key))) continue;
      if (key === 'section' && !v('section')) continue;
      issues.push(issue(row, key, 'invalid', i.message));
    }
  }

  return {
    row,
    admission: issues.length || !parsed.success ? null : parsed.data,
    admissionNo: v('admission_no')?.toUpperCase() ?? null,
    name,
    placement,
    issues,
  };
}
