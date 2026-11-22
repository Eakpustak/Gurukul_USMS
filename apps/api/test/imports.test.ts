import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STUDENT_COLUMNS } from '@usms/shared';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

let t: TestApp;
let staff: string;
let accountant: string;

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'data-tools']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.dataJob.deleteMany();
  const admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  staff = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  await t.app.inject({
    method: 'POST',
    url: '/api/v1/academic-years',
    headers: bearer(admin),
    payload: { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' },
  });
  await t.app.inject({
    method: 'POST',
    url: '/api/v1/academics/classes/quick-setup',
    headers: bearer(admin),
    payload: {
      classes: [
        { name: '8', sections: ['A', 'B'] },
        { name: '11', stream: 'science', sections: ['A'] },
      ],
    },
  });
});
afterAll(() => t.close());

const api = (method: 'GET' | 'POST', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1/data${url}`, headers: bearer(token), payload });

const HEAD =
  'Admission No,First Name,Last Name,Gender,Date of Birth,Class,Stream,Section,Roll No,Guardian Name,Guardian Relation,Guardian Mobile';
const csv = (...lines: string[]) => Buffer.from([HEAD, ...lines].join('\n')).toString('base64');

const upload = (file: string, fileName = 'students.csv', onDuplicate = 'skip', token = staff) =>
  api('POST', '/imports', token, { entity: 'students', fileName, file, onDuplicate });

const GOOD = [
  'A-1,Aarav,Sharma,M,10-06-2014,8,,A,1,Rohit Sharma,Father,98765 43210',
  'A-2,Diya,Sharma,F,01/02/2016,Class 8,,B,1,Rohit Sharma,Father,9876543210', // sibling
  'A-3,Kabir,Rao,Male,2009-03-04,11,Science,A,,Anita Rao,Mother,9123456780',
];

describe('imports — template', () => {
  it('xlsx template has every column and lists this year’s classes', async () => {
    const res = await api('GET', '/imports/templates/students?format=xlsx', staff);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.rawPayload as unknown as ArrayBuffer);
    const head = (wb.getWorksheet('Students')!.getRow(1).values as string[]).filter(Boolean);
    expect(head).toEqual(STUDENT_COLUMNS.map((c) => c.header));
    const readme = wb
      .getWorksheet('Read me')!
      .getSheetValues()
      .flat()
      .filter((v) => typeof v === 'string');
    expect(readme).toContain('Class 11 Science');
  });

  it('csv template is just the header row', async () => {
    const res = await api('GET', '/imports/templates/students?format=csv', staff);
    expect(res.body.replace(/^\uFEFF/, '').trim()).toBe(
      STUDENT_COLUMNS.map((c) => c.header).join(','),
    );
  });
});

describe('imports — dry run', () => {
  it('checks every row and writes no students', async () => {
    const res = await upload(
      csv(
        ...GOOD,
        'A-4,Zoya,,X,31-02-2015,9,,A,,Imran,Uncle,12345', // many problems
        'A-1,Copy,Cat,F,01-01-2015,8,,A,2,Someone,Mother,9000000001', // same adm no as row 2
        'A-6,Ira,Das,F,01-01-2015,8,,A,1,Mala Das,Mother,9000000002', // roll 1 in 8-A taken by row 2
      ),
    );
    expect(res.statusCode, res.body).toBe(201);
    const job = res.json();
    expect(job.status).toBe('validated');
    expect(job.summary).toEqual({ total: 6, create: 3, skip: 0, error: 3 });
    const byRow = Object.fromEntries(job.rows.map((r: { row: number }) => [r.row, r]));
    expect(byRow[2]).toMatchObject({ status: 'create', placement: 'Class 8-A' });
    const bad = byRow[5].issues.map((i: { column: string }) => i.column);
    expect(bad).toEqual(
      expect.arrayContaining([
        'Gender',
        'Date of Birth',
        'Class',
        'Guardian Relation',
        'Guardian Mobile',
      ]),
    );
    expect(byRow[6].issues[0].message).toBe('Same admission no. as row 2');
    expect(byRow[7].issues[0].message).toBe('Same roll no. and section as row 2');
    expect(await t.db.student.count()).toBe(0);
  });

  it('refuses a file without the required columns', async () => {
    const res = await upload(Buffer.from('Name,Class\nAarav,8').toString('base64'));
    expect(res.statusCode).toBe(400);
    expect(res.json().detail).toContain('Admission No');
  });

  it('refuses macro workbooks, fake .xlsx and old .xls files', async () => {
    const fake = Buffer.from('not a zip').toString('base64');
    expect((await upload(fake, 'list.xlsm')).json().detail).toContain('Macro');
    expect((await upload(fake, 'list.xlsx')).json().detail).toContain("isn't an Excel workbook");
    expect((await upload(fake, 'list.xls')).json().detail).toContain(
      '.xls files are not supported',
    );
  });

  it('refuses more than 2,000 rows', async () => {
    const lines = Array.from(
      { length: 2001 },
      (_, i) => `X${i},A,B,M,01-01-2015,8,,A,,G,Father,9000000000`,
    );
    const res = await upload(csv(...lines));
    expect(res.statusCode).toBe(400);
    expect(res.json().detail).toContain('limit is 2000');
  });
});

describe('imports — commit', () => {
  let jobId: string;

  it('adds valid rows, links siblings, purges row data, and is idempotent', async () => {
    jobId = (await upload(csv(...GOOD))).json().id;
    const res = await api('POST', `/imports/${jobId}/commit`, staff, {
      idempotencyKey: 'key-0001',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ status: 'committed', result: { created: 3, skipped: 0 } });
    expect(await t.db.student.count()).toBe(3);
    expect(await t.db.guardian.count()).toBe(2); // Rohit shared by Aarav and Diya

    const stored = await t.db.dataJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(stored.rows).toBeNull();
    expect(stored.outcomes).toBeNull();

    const again = await api('POST', `/imports/${jobId}/commit`, staff, {
      idempotencyKey: 'key-0001',
    });
    expect(again.json().result).toEqual({ created: 3, skipped: 0 });
    const other = await api('POST', `/imports/${jobId}/commit`, staff, {
      idempotencyKey: 'key-0002',
    });
    expect(other.json().status).toBe('committed');
    expect(await t.db.student.count()).toBe(3);

    const audit = await t.db.auditLog.findFirst({ where: { action: 'students.student.import' } });
    expect(audit?.after).toMatchObject({ created: 3, jobId, templateVersion: 'students-v1' });
  });

  it('skips students already in the register, or reports them when asked', async () => {
    const skip = await upload(csv(GOOD[0]!));
    expect(skip.json().summary).toMatchObject({ skip: 1, create: 0 });
    const reject = await upload(csv(GOOD[0]!), 'students.csv', 'reject');
    expect(reject.json().summary).toMatchObject({ error: 1 });
    expect(reject.json().rows[0].issues[0].code).toBe('exists');
  });

  it('re-checks on commit: a row that became a duplicate is not added', async () => {
    const job = (
      await upload(csv('A-9,Neha,Jain,F,01-01-2015,8,,A,9,Raj Jain,Father,9000000009'))
    ).json();
    expect(job.summary.create).toBe(1);
    // Someone admits A-9 by hand in the meantime.
    const other = (
      await upload(csv('A-9,Neha,Jain,F,01-01-2015,8,,A,9,Raj Jain,Father,9000000009'))
    ).json();
    await api('POST', `/imports/${other.id}/commit`, staff, { idempotencyKey: 'key-0003' });
    const res = await api('POST', `/imports/${job.id}/commit`, staff, {
      idempotencyKey: 'key-0004',
    });
    expect(res.json().result).toEqual({ created: 0, skipped: 1 });
  });

  it('expired checks must be redone', async () => {
    const job = (
      await upload(csv('A-10,Om,Roy,M,01-01-2015,8,,B,5,Ravi Roy,Father,9000000010'))
    ).json();
    await t.db.dataJob.update({
      where: { id: job.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const res = await api('POST', `/imports/${job.id}/commit`, staff, {
      idempotencyKey: 'key-0005',
    });
    expect(res.statusCode).toBe(409);
    const stored = await t.db.dataJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(stored.status).toBe('expired');
    expect(stored.rows).toBeNull();
  });
});

describe('imports — excel, report, history, permissions', () => {
  it('reads real .xlsx files: number-typed mobiles and date cells', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Students');
    ws.addRow(HEAD.split(','));
    ws.addRow([
      'X-1',
      'Meera',
      'Iyer',
      'Female',
      new Date(Date.UTC(2015, 4, 9)),
      8,
      '',
      'B',
      7,
      'Lata Iyer',
      'Mother',
      9876500011,
    ]);
    const file = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
    const res = await upload(file, 'class8.xlsx');
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ fileType: 'xlsx', summary: { create: 1, error: 0 } });
  });

  it('error report lists row, column and problem without cell values', async () => {
    const job = (
      await upload(csv('A-20,Zoya,Khan,X,01-01-2015,8,,A,,Imran Khan,Father,12345'))
    ).json();
    const res = await api('GET', `/imports/${job.id}/errors.csv`, staff);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.body).toContain('2,Gender,"Use Male, Female or Other"');
    expect(res.body).not.toMatch(/12345|Zoya|Imran/);
  });

  it('lists recent imports without row data', async () => {
    const res = await api('GET', '/imports', staff);
    expect(res.json().data.length).toBeGreaterThan(3);
    expect(res.json().data[0]).not.toHaveProperty('rows');
  });

  it('accountant cannot import', async () => {
    expect((await upload(csv(GOOD[0]!), 'a.csv', 'skip', accountant)).statusCode).toBe(403);
  });
});

describe('imports — staff', () => {
  const STAFF_HEAD =
    'Employee Code,First Name,Last Name,Gender,Designation,Department,Mobile,Email,Joined On';
  const staffCsv = (...lines: string[]) =>
    Buffer.from([STAFF_HEAD, ...lines].join('\n')).toString('base64');
  const uploadStaff = (file: string, onDuplicate = 'skip') =>
    api('POST', '/imports', staff, { entity: 'staff', fileName: 'staff.csv', file, onDuplicate });

  beforeAll(async () => {
    await setModule(t, 'staff', true);
    await t.db.staffAssignment.deleteMany();
    await t.db.staff.deleteMany();
  });

  it('the staff template has the staff columns', async () => {
    const res = await api('GET', '/imports/templates/staff?format=csv', staff);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.body).toContain('Employee Code,First Name');
  });

  it('checks, then imports staff matched by employee code', async () => {
    const job = (
      await uploadStaff(
        staffCsv(
          'EMP-001,Anita,Rao,F,TGT,Mathematics,98110 00001,anita@school.test,01-06-2020',
          'EMP-002,Dev,Sen,M,Accountant,,9811000002,,',
          'EMP-001,Copy,Cat,F,PRT,,,,', // duplicate code in the file
          'EMP-004,,Nair,X,,,123,,31-02-2020', // many problems
        ),
      )
    ).json();
    expect(job.summary).toEqual({ total: 4, create: 2, skip: 0, error: 2 });
    const bad = job.rows
      .find((r: { row: number }) => r.row === 5)
      .issues.map((i: { column: string }) => i.column);
    expect(bad).toEqual(
      expect.arrayContaining(['First Name', 'Gender', 'Designation', 'Mobile', 'Joined On']),
    );

    const done = await api('POST', `/imports/${job.id}/commit`, staff, {
      idempotencyKey: 'staff-key-1',
    });
    expect(done.json().result).toEqual({ created: 2, skipped: 0 });
    const anita = await t.db.staff.findUniqueOrThrow({ where: { employeeCode: 'EMP-001' } });
    expect(anita).toMatchObject({
      phone: '9811000001',
      email: 'anita@school.test',
      designation: 'TGT',
    });

    const again = (await uploadStaff(staffCsv('EMP-002,Dev,Sen,M,Accountant,,,,'))).json();
    expect(again.summary).toMatchObject({ skip: 1, create: 0 });
  });

  it('is refused while the staff module is off', async () => {
    await setModule(t, 'staff', false);
    const res = await uploadStaff(staffCsv('EMP-009,Ira,Das,F,TGT,,,,'));
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('MODULE_DISABLED');
    await setModule(t, 'staff', true);
  });
});
