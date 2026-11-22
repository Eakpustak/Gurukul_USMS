/** Spreadsheet row → staff record. Pure (no DB); messages never echo cell values. */
import { STAFF_COLUMNS, StaffCreateSchema, type ImportIssue } from '@usms/shared';
import type { z } from 'zod';
import type { RawRow } from '../../../platform/imports.js';

const HEADER = Object.fromEntries(STAFF_COLUMNS.map((c) => [c.key, c.header]));
const FIELD_TO_KEY: Record<string, string> = {
  employeeCode: 'employee_code',
  firstName: 'first_name',
  middleName: 'middle_name',
  lastName: 'last_name',
  gender: 'gender',
  designation: 'designation',
  department: 'department',
  phone: 'phone',
  email: 'email',
  dob: 'dob',
  joinedOn: 'joined_on',
  qualification: 'qualification',
  address: 'address',
};
const GENDER: Record<string, string> = {
  m: 'male',
  male: 'male',
  f: 'female',
  female: 'female',
  o: 'other',
  other: 'other',
};

/** DD-MM-YYYY, DD/MM/YYYY or ISO → YYYY-MM-DD, or null. */
export function parseDate(v: string): string | null {
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  let y: number, mo: number, d: number;
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(v)))
    [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
    ? date.toISOString().slice(0, 10)
    : null;
}

export interface ParsedStaffRow {
  row: number;
  data: z.output<typeof StaffCreateSchema> | null;
  code: string | null;
  name: string | null;
  issues: ImportIssue[];
}

export function parseStaffRow(row: number, raw: RawRow): ParsedStaffRow {
  const v = (k: string) => {
    const t = (raw[k] ?? '').replace(/\s+/g, ' ').trim();
    return t === '' ? undefined : t;
  };
  const issues: ImportIssue[] = [];
  const add = (key: string | null, code: string, message: string) =>
    issues.push({ row, column: key ? (HEADER[key] ?? key) : null, code, message });

  for (const c of STAFF_COLUMNS)
    if (c.required && !v(c.key)) add(c.key, 'required', `${c.header} is required`);
  const g = v('gender');
  const gender = g ? GENDER[g.toLowerCase().replace(/[^a-z]/g, '')] : undefined;
  if (g && !gender) add('gender', 'invalid', 'Use Male, Female or Other');
  const date = (k: string) => {
    const s = v(k);
    if (!s) return '';
    const d = parseDate(s);
    if (!d) add(k, 'invalid_date', 'Use DD-MM-YYYY');
    return d ?? '';
  };
  const input = {
    employeeCode: v('employee_code') ?? '',
    firstName: v('first_name') ?? '',
    middleName: v('middle_name') ?? '',
    lastName: v('last_name') ?? '',
    gender: (gender ?? '') as 'male',
    designation: v('designation') ?? '',
    department: v('department') ?? '',
    phone: v('phone') ?? '',
    email: v('email') ?? '',
    dob: date('dob'),
    joinedOn: date('joined_on') || undefined,
    qualification: v('qualification') ?? '',
    address: v('address') ?? '',
  };
  const parsed = StaffCreateSchema.safeParse(input);
  if (!parsed.success) {
    for (const i of parsed.error.issues) {
      const key = FIELD_TO_KEY[String(i.path[0])] ?? null;
      if (key && issues.some((x) => x.column === HEADER[key])) continue;
      add(key, 'invalid', i.message);
    }
  }
  return {
    row,
    data: issues.length || !parsed.success ? null : parsed.data,
    code: v('employee_code')?.toUpperCase() ?? null,
    name: [v('first_name'), v('middle_name'), v('last_name')].filter(Boolean).join(' ') || null,
    issues,
  };
}
