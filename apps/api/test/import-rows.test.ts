import { describe, expect, it } from 'vitest';
import {
  parseDate,
  parseStudentRow,
  type YearClass,
} from '../src/modules/students/services/import-rows.js';

const classes: YearClass[] = [
  { id: 'c8', name: '8', stream: null, label: 'Class 8', sections: [{ id: 's8a', name: 'A' }] },
  { id: 'lkg', name: 'LKG', stream: null, label: 'LKG', sections: [{ id: 'slkg', name: 'A' }] },
  {
    id: 'c11s',
    name: '11',
    stream: 'science',
    label: 'Class 11 Science',
    sections: [{ id: 's11', name: 'A' }],
  },
];
// Real UUIDs aren't needed for parsing, but the schema requires them for sectionId.
for (const c of classes)
  for (const s of c.sections)
    s.id = `0189${s.id.padEnd(4, '0')}-0000-7000-8000-000000000000`.replace(/[^0-9a-f-]/g, '0');

const good = {
  admission_no: 'a-101',
  first_name: 'Aarav',
  last_name: 'Sharma',
  gender: 'M',
  dob: '10/06/2014',
  class: 'Std. 8th',
  section: 'a',
  roll_no: '5',
  blood_group: 'o +ve',
  category: 'Gen',
  guardian_name: 'Rohit Sharma',
  guardian_relation: 'Papa',
  guardian_phone: '98765 43210',
};

describe('import rows', () => {
  it('reads Indian dates day-first and rejects impossible ones', () => {
    expect(parseDate('05-06-2014')).toBe('2014-06-05');
    expect(parseDate('5/6/2014')).toBe('2014-06-05');
    expect(parseDate('2014-06-05')).toBe('2014-06-05');
    expect(parseDate('31-02-2014')).toBeNull();
    expect(parseDate('June 5')).toBeNull();
  });

  it('normalises a messy but valid row into an admission', () => {
    const r = parseStudentRow(2, good, classes);
    expect(r.issues).toEqual([]);
    expect(r.placement).toBe('Class 8-A');
    expect(r.admission).toMatchObject({
      admissionNo: 'A-101', // normalised by the admission schema
      student: { gender: 'male', dob: '2014-06-10', bloodGroup: 'O+', category: 'general' },
      guardians: [{ relation: 'father', isPrimary: true }],
      enrollment: { rollNo: 5 },
    });
  });

  it('reports every problem with its column, never the cell value', () => {
    const r = parseStudentRow(
      7,
      {
        ...good,
        gender: 'x',
        dob: '31-02-2014',
        class: '9',
        guardian_phone: '12345',
        aadhaar_last4: '1234 5678 9012',
        first_name: '',
      },
      classes,
    );
    expect(r.admission).toBeNull();
    const by = Object.fromEntries(r.issues.map((i) => [i.column, i.message]));
    expect(by).toMatchObject({
      'First Name': 'First Name is required',
      Gender: 'Use Male, Female or Other',
      'Date of Birth': 'Use DD-MM-YYYY',
      Class: "This class isn't set up for the current year",
      'Guardian Mobile': 'Enter a 10-digit mobile number',
      'Aadhaar Last 4': "Don't enter the full Aadhaar — only its last 4 digits",
    });
    expect(JSON.stringify(r.issues)).not.toMatch(/12345|9012|31-02/);
    expect(r.issues.every((i) => i.row === 7)).toBe(true);
  });

  it('asks for the stream when a class is split by stream', () => {
    const r = parseStudentRow(3, { ...good, class: '11' }, classes);
    expect(r.issues.map((i) => i.code)).toContain('stream_required');
    const ok = parseStudentRow(3, { ...good, class: '11', stream: 'Sci' }, classes);
    expect(ok.placement).toBe('Class 11 Science-A');
  });
});
