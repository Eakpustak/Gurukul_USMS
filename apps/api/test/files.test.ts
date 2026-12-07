import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFiles } from '../src/modules/core-files/index.js';
import { createSigner } from '../src/modules/core-files/services/signing.js';
import { sniff } from '../src/modules/core-files/services/sniff.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

// A real 1×1 PNG and a minimal PDF.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

let t: TestApp;
let admin: string;
let teacher: string;
let studentId: string;
let sectionId: string;

const api = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
const fetchLink = (url: string) => t.app.inject({ method: 'GET', url });

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  const tUser = await createUser(t.db, 'teacher');
  teacher = (await login(t.app, tUser.email)).token;
  await api('POST', '/academic-years', admin, {
    label: '2026-27',
    startDate: '2026-04-01',
    endDate: '2027-03-31',
  });
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '8', sections: ['A'] }],
  });
  sectionId = (await api('GET', '/academics/classes', admin)).json().data[0].sections[0].id;
  studentId = (
    await api('POST', '/students', admin, {
      student: { firstName: 'Ira', gender: 'female', dob: '2014-05-05', bloodGroup: 'B+' },
      guardians: [{ name: 'Suresh Iyer', phone: '9876500001', relation: 'father' }],
      enrollment: { sectionId, rollNo: 4 },
    })
  ).json().id;
  // The teacher is class teacher of 8-A (own-class read).
  const staff = (
    await api('POST', '/staff', admin, { firstName: 'Mala', gender: 'female', designation: 'TGT' })
  ).json();
  await t.db.staff.update({ where: { id: staff.id }, data: { userId: tUser.id } });
  await api('PUT', `/staff/${staff.id}/class-teacher`, admin, { sectionIds: [sectionId] });
});
afterAll(() => t.close());

describe('core.files basics', () => {
  it('recognises files by content, not name', () => {
    expect(sniff(PNG)).toBe('image/png');
    expect(sniff(PDF)).toBe('application/pdf');
    expect(sniff(Buffer.from('<html><script>alert(1)</script></html>'))).toBeNull();
  });

  it('signed links expire and cannot be altered', () => {
    const s = createSigner('x'.repeat(40));
    const url = new URL(s.url('school-a', 'id-1', { now: 1_000_000_000_000 }), 'http://x');
    const exp = Number(url.searchParams.get('exp'));
    const sig = url.searchParams.get('sig')!;
    expect(url.searchParams.get('s')).toBe('school-a');
    expect(s.verify('school-a', 'id-1', exp, sig, false, 1_000_000_000_000)).toBe(true);
    expect(s.verify('school-a', 'id-2', exp, sig, false, 1_000_000_000_000)).toBe(false);
    // The same link can't be replayed against another school.
    expect(s.verify('school-b', 'id-1', exp, sig, false, 1_000_000_000_000)).toBe(false);
    expect(s.verify('school-a', 'id-1', exp, sig, true, 1_000_000_000_000)).toBe(false);
    expect(s.verify('school-a', 'id-1', exp, sig, false, 1_000_000_000_000 + 301_000)).toBe(false);
  });

  it('a caller may raise the size cap for one use, but never above 20 MB', async () => {
    const files = createFiles(t.ctx, {
      put: async () => {},
      get: async () => Buffer.alloc(0),
      remove: async () => {},
    });
    const pdf = (mb: number) => Buffer.concat([PDF, Buffer.alloc(mb * 1024 * 1024)]);
    const store = (data: Buffer, maxBytes?: number) =>
      files.store(t.db, {
        data,
        fileName: 'a.pdf',
        kind: 'document',
        ownerType: 'test',
        ownerId: studentId,
        actorId: null,
        maxBytes,
      });
    await expect(store(pdf(6))).rejects.toThrow('larger than 5 MB');
    await expect(store(pdf(11), 10 * 1024 * 1024)).rejects.toThrow('larger than 10 MB');
    await expect(store(pdf(21), 50 * 1024 * 1024)).rejects.toThrow('larger than 20 MB');
  });
});

describe('student photo', () => {
  let firstUrl: string;

  it('rejects files that are not images', async () => {
    const fake = await api('PUT', `/students/${studentId}/photo`, admin, {
      fileName: 'me.png',
      file: Buffer.from('<svg onload=alert(1)>').toString('base64'),
    });
    expect(fake.statusCode).toBe(400);
    const pdf = await api('PUT', `/students/${studentId}/photo`, admin, {
      fileName: 'me.png',
      file: PDF.toString('base64'),
    });
    expect(pdf.json().detail).toBe('Use a JPG, PNG or WebP image.');
  });

  it('stores a photo and serves it through a short-lived signed link', async () => {
    const res = await api('PUT', `/students/${studentId}/photo`, admin, {
      fileName: 'ira.png',
      file: PNG.toString('base64'),
    });
    expect(res.statusCode, res.body).toBe(200);
    firstUrl = res.json().photoUrl;
    expect(firstUrl).toMatch(/^\/api\/v1\/files\/[0-9a-f-]+\?s=[0-9a-f-]+&exp=\d+&sig=/);
    const img = await fetchLink(firstUrl);
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['x-content-type-options']).toBe('nosniff');
    expect(img.headers['content-security-policy']).toContain('sandbox');
    expect(img.rawPayload.equals(PNG)).toBe(true);

    expect((await fetchLink(firstUrl.replace(/sig=.{4}/, 'sig=AAAA'))).statusCode).toBe(404);
    expect((await fetchLink(firstUrl.replace(/exp=\d+/, 'exp=9999999999'))).statusCode).toBe(404);
    expect(
      (await fetchLink(`/api/v1/files/${firstUrl.split('/')[4]!.split('?')[0]}`)).statusCode,
    ).toBe(400);
  });

  it('replacing the photo retires the old file', async () => {
    const res = await api('PUT', `/students/${studentId}/photo`, admin, {
      fileName: 'ira2.png',
      file: PNG.toString('base64'),
    });
    expect((await fetchLink(res.json().photoUrl)).statusCode).toBe(200);
    expect((await fetchLink(firstUrl)).statusCode).toBe(404);
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'students.photo.set' },
      orderBy: { at: 'desc' },
    });
    expect(Object.keys(audit?.after as object).sort()).toEqual(['fileId', 'size']);
  });
});

describe('student documents', () => {
  it('office adds a document; it opens inline or downloads', async () => {
    const res = await api('POST', `/students/${studentId}/documents`, admin, {
      type: 'birth_certificate',
      fileName: 'birth.pdf',
      file: PDF.toString('base64'),
    });
    expect(res.statusCode, res.body).toBe(200);
    const doc = res.json().documents[0];
    expect(doc).toMatchObject({
      type: 'birth_certificate',
      mime: 'application/pdf',
      fileName: 'birth.pdf',
    });
    const inline = await fetchLink(doc.url);
    expect(inline.headers['content-disposition']).toMatch(/^inline/);
    const dl = await fetchLink(doc.downloadUrl);
    expect(dl.headers['content-disposition']).toMatch(/^attachment; filename="birth\.pdf"/);
  });

  it('there is no Aadhaar-copy document type', async () => {
    const res = await api('POST', `/students/${studentId}/documents`, admin, {
      type: 'aadhaar',
      fileName: 'a.pdf',
      file: PDF.toString('base64'),
    });
    expect(res.statusCode).toBe(400);
  });

  it('teachers see the photo but not documents', async () => {
    const res = (await api('GET', `/students/${studentId}`, teacher)).json();
    expect(res.photoUrl).toBeTruthy();
    expect(res.documents).toBeNull();
  });

  it('removing a document retires its links', async () => {
    const before = (await api('GET', `/students/${studentId}`, admin)).json().documents[0];
    const res = await api('DELETE', `/students/${studentId}/documents/${before.id}`, admin);
    expect(res.json().documents).toEqual([]);
    expect((await fetchLink(before.url)).statusCode).toBe(404);
  });
});

describe('ID cards', () => {
  it("returns a section's cards with school and validity", async () => {
    const res = await api('GET', `/students/id-cards?sectionId=${sectionId}`, admin);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      placement: 'Class 8-A',
      year: { label: '2026-27', validTill: '2027-03-31' },
    });
    expect(body.cards[0]).toMatchObject({
      name: 'Ira',
      rollNo: 4,
      bloodGroup: 'B+',
      guardianPhone: '9876500001',
    });
    expect(body.cards[0].photoUrl).toBeTruthy();
    expect(
      (await api('GET', `/students/id-cards?sectionId=${sectionId}`, teacher)).statusCode,
    ).toBe(403);
  });
});
