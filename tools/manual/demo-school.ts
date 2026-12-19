/**
 * A made-up school for the user manual's screenshots (tools/manual/shots.ts): a year with its
 * calendar, classes and subjects, ~150 students with parents, staff with logins, a month of
 * attendance, notices, events, fees (structure, installments, concessions, dues, today's
 * collection) and Term 1 results for Class 8-A, published. Everything goes through the API's own
 * endpoints, in process (like the tests), into a database schema made for the purpose.
 *
 * Every name is invented. Logins all use DEMO_PASSWORD.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { loadConfig } from '../../apps/api/src/platform/config/index.js';
import { createPrisma, type Db } from '../../apps/api/src/platform/db/index.js';
import { buildApp } from '../../apps/api/src/app.js';
import { provisionSchools } from '../../apps/api/src/provision.js';
import { tenant } from '../../apps/api/src/platform/tenant.js';
import { Services } from '../../apps/api/src/platform/services.js';
import { hashPassword } from '../../apps/api/src/modules/core-auth/index.js';
import {
  GRADE_PRESETS,
  SAMPLE_BELL_SCHEDULE,
  fromMinutes,
  toMinutes,
  financialYearOf,
  todayIst,
  type BellSchedule,
} from '../../packages/shared/src/index.js';

export const DEMO_PASSWORD = 'Demo-school-2026';
export const DEMO_SCHOOL = 'Green Valley Demo School';
export const DEMO_USERS = {
  admin: 'admin@demo.school',
  principal: 'principal@demo.school',
  office: 'office@demo.school',
  accountant: 'accounts@demo.school',
  kavya: 'kavya@demo.school',
  meena: 'meena@demo.school',
  ravi: 'ravi@demo.school',
  sunil: 'sunil@demo.school',
  parent: 'parent@demo.school',
  gate: 'gate@demo.school',
  nurse: 'nurse@demo.school',
  librarian: 'librarian@demo.school',
  warden: 'warden@demo.school',
  store: 'store@demo.school',
} as const;
type Who = keyof typeof DEMO_USERS;

const FIRST = {
  f: [
    'Aditi',
    'Ananya',
    'Bhavya',
    'Diya',
    'Ishita',
    'Kavya',
    'Meera',
    'Navya',
    'Pooja',
    'Riya',
    'Sanvi',
    'Tanvi',
    'Avni',
    'Esha',
    'Gauri',
    'Jiya',
    'Khushi',
    'Lavanya',
    'Nidhi',
    'Prachi',
    'Sneha',
    'Trisha',
    'Vaani',
    'Zoya',
    'Anika',
  ],
  m: [
    'Aarav',
    'Arjun',
    'Dev',
    'Ishaan',
    'Kabir',
    'Krish',
    'Manav',
    'Nikhil',
    'Om',
    'Pranav',
    'Rohan',
    'Sai',
    'Tanmay',
    'Vihaan',
    'Yash',
    'Aditya',
    'Ayaan',
    'Dhruv',
    'Harsh',
    'Laksh',
    'Neel',
    'Rudra',
    'Shaurya',
    'Vivaan',
    'Atharv',
  ],
};
const LAST = [
  'Sharma',
  'Patnaik',
  'Das',
  'Mohanty',
  'Verma',
  'Nayak',
  'Iyer',
  'Gupta',
  'Sahu',
  'Mishra',
  'Rao',
  'Panda',
  'Singh',
  'Behera',
  'Reddy',
  'Jena',
  'Kumar',
  'Pradhan',
];
const BLOOD = ['O+', 'B+', 'A+', 'AB+', 'O-', 'B-'] as const;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
/** Deterministic "random" so the screenshots don't change from run to run. */
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

export async function seedDemoSchool(databaseUrl: string, filesDir: string) {
  const config = loadConfig({
    ...process.env,
    NODE_ENV: 'development',
    DATABASE_URL: databaseUrl,
    FILES_DIR: filesDir,
    SMS_DRIVER: 'memory',
    EMAIL_DRIVER: 'memory',
    DEFAULT_SCHOOL: 'default',
    SCHOOL_NAME: DEMO_SCHOOL,
    AUTH_RATE_LIMIT_PER_MIN: '100000',
    LOG_LEVEL: 'warn',
  });
  const db: Db = createPrisma(config.DATABASE_URL);
  const { app, ctx } = await buildApp({ config, db });
  await provisionSchools(db, ctx.registry, { defaultSchool: 'default', schoolName: DEMO_SCHOOL });
  await app.ready();
  const school = await db.school.findUniqueOrThrow({ where: { slug: 'default' } });

  const tok = {} as Record<Who, string>;
  const api = async (who: Who | null, method: string, url: string, payload?: object) => {
    const res = await app.inject({
      method: method as 'GET',
      url: `/api/v1${url}`,
      headers: who ? { authorization: `Bearer ${tok[who]}` } : {},
      payload,
    });
    if (res.statusCode >= 300)
      throw new Error(`${method} ${url} → ${res.statusCode}: ${res.body.slice(0, 300)}`);
    return res.body ? res.json() : null;
  };
  /** A step that only adds polish: report and go on if it fails. */
  const soft = async (what: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      console.warn(`  ! ${what}: ${(e as Error).message}`);
    }
  };

  try {
    // ---------- Every module on; parent extras on ----------
    await db.moduleState.updateMany({ where: { schoolId: school.id }, data: { enabled: true } });
    // The manual shows finished features only: no developer demo.
    await db.moduleState.updateMany({
      where: { schoolId: school.id, key: { in: ['demo'] } },
      data: { enabled: false },
    });
    await db.featureFlag.updateMany({
      where: {
        schoolId: school.id,
        key: {
          in: [
            'attendance.absence-alerts',
            'fees.parent_view',
            'fees.late_fine',
            'exams.parent_results',
            'exams.parent_hall_tickets',
            'communication.messages',
            'health.parent_view',
          ],
        },
      },
      data: { enabled: true },
    });
    await ctx.registry.reload();

    // ---------- People with logins ----------
    const hash = await hashPassword(DEMO_PASSWORD);
    const userIds = {} as Record<Who, string>;
    const people: Array<[Who, string, string]> = [
      ['admin', 'Super Admin', 'super_admin'],
      ['principal', 'Ananya Rao', 'principal'],
      ['office', 'Suresh Patnaik', 'admin_staff'],
      ['accountant', 'Meera Das', 'accountant'],
      ['kavya', 'Kavya Mishra', 'class_teacher'],
      ['meena', 'Meena Iyer', 'teacher'],
      ['ravi', 'Ravi Nayak', 'teacher'],
      ['sunil', 'Sunil Behera', 'teacher'],
      ['gate', 'Prakash Sahu', 'gate_security'],
      ['nurse', 'Lata Mohanty', 'school_nurse'],
      ['librarian', 'Rekha Dash', 'librarian'],
      ['warden', 'Bijay Swain', 'warden'],
      ['store', 'Gopal Rout', 'store_keeper'],
    ];
    await tenant.run(school.id, async () => {
      for (const [k, name, role] of people) {
        const r = await db.role.findFirstOrThrow({ where: { key: role } });
        const u = await db.user.create({
          data: {
            email: DEMO_USERS[k],
            name,
            passwordHash: hash,
            theme: 'light',
            roles: { create: { roleId: r.id } },
          },
        });
        userIds[k] = u.id;
      }
    });
    const signIn = async (k: Who) => {
      tok[k] = (
        await api(null, 'POST', '/auth/login', { email: DEMO_USERS[k], password: DEMO_PASSWORD })
      ).accessToken;
    };
    for (const [k] of people) await signIn(k);
    // As if the Super Admin had switched the modules on (the setup guide counts that step done).
    await db.moduleState.updateMany({
      where: { schoolId: school.id, enabled: true },
      data: { enabledAt: new Date(), enabledBy: userIds.admin },
    });

    // ---------- School profile, year, calendar ----------
    const today = todayIst();
    const y = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0);
    await soft('profile', () =>
      api('admin', 'PATCH', '/settings/school', {
        name: DEMO_SCHOOL,
        address: 'Plot 12, Saheed Nagar, Bhubaneswar, Odisha 751007',
        phone: '0674 2540000',
        email: 'office@demo.school',
        board: 'cbse',
        affiliationNo: '1530000',
      }),
    );
    await soft('logo', () =>
      api('admin', 'PUT', '/settings/logo', {
        fileName: 'logo.png',
        file: readFileSync(new URL('./demo-logo.png', import.meta.url)).toString('base64'),
      }),
    );
    const year = await api('admin', 'POST', '/academic-years', {
      label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
      startDate: `${y}-04-01`,
      endDate: `${y + 1}-03-31`,
      makeCurrent: true,
    });
    const yearId = year.id as string;
    await soft('week', () =>
      api('admin', 'PUT', `/academic-years/${yearId}/week`, {
        weeklyOff: [0],
        offSaturdays: [2, 4],
      }),
    );
    await soft('terms', () =>
      api('office', 'PUT', `/academic-years/${yearId}/terms`, {
        terms: [
          { name: 'Term 1', startDate: `${y}-04-01`, endDate: `${y}-09-30` },
          { name: 'Term 2', startDate: `${y}-10-01`, endDate: `${y + 1}-03-31` },
        ],
      }),
    );
    await soft('national holidays', () =>
      api('office', 'POST', `/academic-years/${yearId}/holidays/national`),
    );
    for (const h of [
      {
        title: 'Summer vacation',
        startDate: `${y}-05-15`,
        endDate: `${y}-06-15`,
        type: 'vacation',
      },
      { title: 'Durga Puja', startDate: `${y}-10-19`, endDate: `${y}-10-24`, type: 'festival' },
      {
        title: 'Winter break',
        startDate: `${y}-12-25`,
        endDate: `${y + 1}-01-01`,
        type: 'vacation',
      },
    ])
      await soft(`holiday ${h.title}`, () =>
        api('office', 'POST', `/academic-years/${yearId}/holidays`, h),
      );

    // ---------- Classes and subjects ----------
    await api('admin', 'POST', '/academics/classes/quick-setup', {
      classes: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'].map((name) => ({
        name,
        sections: ['6', '8'].includes(name) ? ['A', 'B'] : ['A'],
      })),
    });
    const classes = (await api('admin', 'GET', '/academics/classes')).data as Array<{
      id: string;
      name: string;
      sections: Array<{ id: string; name: string }>;
    }>;
    const cls = (n: string) => classes.find((c) => c.name === n)!;
    const SUBJ = [
      ['ENG', 'English'],
      ['HIN', 'Hindi'],
      ['MATH', 'Mathematics'],
      ['SCI', 'Science'],
      ['SST', 'Social Science'],
      ['ODI', 'Odia'],
      ['CS', 'Computer Science'],
    ] as const;
    const sub = {} as Record<(typeof SUBJ)[number][0], string>;
    for (const [code, name] of SUBJ)
      sub[code] = (await api('admin', 'POST', '/academics/subjects', { code, name })).id;
    for (const c of classes)
      await api('admin', 'PUT', `/academics/classes/${c.id}/subjects`, {
        subjects: SUBJ.map(([code]) => ({ subjectId: sub[code], optional: code === 'CS' })),
      });

    // ---------- Staff ----------
    const staffIds = {} as Record<string, string>;
    const STAFF: Array<[string, string, string, 'female' | 'male', Who | null]> = [
      ['Ananya', 'Rao', 'Principal', 'female', 'principal'],
      ['Suresh', 'Patnaik', 'Office Superintendent', 'male', 'office'],
      ['Meera', 'Das', 'Accountant', 'female', 'accountant'],
      ['Kavya', 'Mishra', 'TGT English', 'female', 'kavya'],
      ['Meena', 'Iyer', 'TGT Mathematics', 'female', 'meena'],
      ['Ravi', 'Nayak', 'TGT Science', 'male', 'ravi'],
      ['Sunil', 'Behera', 'TGT Social Science', 'male', 'sunil'],
      ['Priya', 'Sahu', 'PRT', 'female', null],
      ['Amit', 'Jena', 'PGT Computer Science', 'male', null],
      ['Rekha', 'Pradhan', 'TGT Hindi', 'female', null],
      ['Bikash', 'Panda', 'PET', 'male', null],
    ];
    for (const [first, last, designation, gender, login] of STAFF) {
      const s = await api('admin', 'POST', '/staff', {
        firstName: first,
        lastName: last,
        gender,
        designation,
        phone: `98610${String(10000 + Object.keys(staffIds).length * 37)}`,
        // Joined over the past years, so service books start well before today.
        joinedOn: `${2012 + ((Object.keys(staffIds).length * 3) % 12)}-06-${10 + Object.keys(staffIds).length}`,
      });
      staffIds[first] = s.id;
      if (login) await db.staff.update({ where: { id: s.id }, data: { userId: userIds[login] } });
    }
    const s8A = cls('8').sections.find((s) => s.name === 'A')!.id;
    const s6A = cls('6').sections.find((s) => s.name === 'A')!.id;
    const s6B = cls('6').sections.find((s) => s.name === 'B')!.id;
    const s8B = cls('8').sections.find((s) => s.name === 'B')!.id;
    await api('admin', 'PUT', `/staff/${staffIds.Kavya}/class-teacher`, { sectionIds: [s8A, s8B] });
    await api('admin', 'PUT', `/staff/${staffIds.Priya}/class-teacher`, { sectionIds: [s6A] });
    await api('admin', 'PUT', `/staff/${staffIds.Rekha}/class-teacher`, { sectionIds: [s6B] });
    const TEACHES: Record<string, Array<(typeof SUBJ)[number][0]>> = {
      Kavya: ['ENG'],
      Meena: ['MATH'],
      Ravi: ['SCI'],
      Sunil: ['SST'],
    };
    for (const [name, subs] of Object.entries(TEACHES))
      await api('admin', 'PUT', `/staff/${staffIds[name]}/subjects`, {
        assignments: [s8A, s8B, s6A, s6B].flatMap((sectionId) =>
          subs.map((s) => ({ sectionId, subjectId: sub[s] })),
        ),
      });

    // ---------- Students ----------
    const roster: Record<string, string[]> = {};
    const names = new Map<string, string>();
    let n = 0;
    let parentGuardian = '';
    const sizes: Array<[string, number]> = [
      [s8A, 26],
      [s6A, 24],
      [s6B, 22],
      ...classes
        .filter((c) => !['6', '8'].includes(c.name))
        .map((c) => [c.sections[0]!.id, 8] as [string, number]),
      [s8B, 10],
    ];
    for (const [sectionId, size] of sizes) {
      const birthYear =
        2026 - 6 - Number(classes.find((c) => c.sections.some((s) => s.id === sectionId))!.name);
      roster[sectionId] = [];
      for (let i = 0; i < size; i++) {
        n++;
        const female = (n * 7) % 2 === 0;
        const first = female ? FIRST.f[n % 25]! : FIRST.m[(n * 3) % 25]!;
        const last = LAST[(n * 5) % LAST.length]!;
        const isAarav = sectionId === s8A && i === 0;
        const res = await api('office', 'POST', '/students', {
          admittedOn: `${y}-04-01`,
          student: {
            firstName: isAarav ? 'Aarav' : first,
            lastName: isAarav ? 'Sharma' : last,
            gender: isAarav ? 'male' : female ? 'female' : 'male',
            dob: `${birthYear}-${String(1 + (n % 12)).padStart(2, '0')}-${String(1 + (n % 27)).padStart(2, '0')}`,
            bloodGroup: BLOOD[n % BLOOD.length],
            address: `${10 + (n % 90)}, Sector ${1 + (n % 9)}, Bhubaneswar`,
          },
          guardians: [
            {
              name: isAarav ? 'Neha Sharma' : `${FIRST.f[(n + 11) % 25]} ${last}`,
              phone: `9${String(800000000 + n * 7919).slice(0, 9)}`,
              relation: 'mother',
              ...(isAarav ? { email: DEMO_USERS.parent } : {}),
            },
          ],
          enrollment: { sectionId, rollNo: i + 1 },
        });
        roster[sectionId]!.push(res.id);
        names.set(res.id, isAarav ? 'Aarav' : first);
        if (isAarav) parentGuardian = res.guardians[0].id;
      }
    }
    const aarav = roster[s8A]![0]!;

    // Aarav's mother has the parent app, signing in with email + password for the screenshots.
    await soft('parent sign-in methods', () =>
      api('admin', 'PUT', '/settings/sign-in', { parentMethods: ['phone_otp', 'email_password'] }),
    );
    await api('office', 'POST', `/students/guardians/${parentGuardian}/access`);
    await tenant.run(school.id, async () => {
      const u = await db.user.findFirstOrThrow({ where: { email: DEMO_USERS.parent } });
      await db.user.update({
        where: { id: u.id },
        data: { passwordHash: hash, mustChangePassword: false, theme: 'light' },
      });
      userIds.parent = u.id;
    });
    await signIn('parent');

    // ---------- Attendance: the last 4 weeks for 6-A, 6-B, 8-A; today for two of them ----------
    const nthSat = (d: string) => (weekday(d) === 6 ? Math.ceil(Number(d.slice(8)) / 7) : 0);
    const schoolDay = (d: string) =>
      weekday(d) !== 0 &&
      ![2, 4].includes(nthSat(d)) &&
      !(d >= `${y}-12-25` && d <= `${y + 1}-01-01`);
    for (let back = 28; back >= 0; back--) {
      const d = addDays(today, -back);
      if (!schoolDay(d)) continue;
      for (const sectionId of [s8A, s6A, s6B]) {
        if (back === 0 && sectionId === s6B) continue; // still to mark today
        const records = roster[sectionId]!.map((studentId, i) => {
          const r = rnd();
          const status =
            i === 3 && back > 20 ? 'absent' : r < 0.05 ? 'absent' : r < 0.07 ? 'late' : 'present';
          return { studentId, status };
        });
        await soft(`attendance ${d}`, () =>
          back === 0
            ? api(
                sectionId === s8A ? 'kavya' : 'office',
                'PUT',
                `/attendance/sections/${sectionId}/${d}`,
                { records },
              )
            : api('office', 'PUT', `/attendance/sections/${sectionId}/${d}`, {
                records,
                reason: 'Entered from the paper register',
              }),
        );
      }
    }

    // ---------- Notices and events ----------
    const notices = [
      {
        title: 'Half-yearly results and PTM',
        body: 'Report cards will be handed over at the parent–teacher meeting on Saturday, 9:30 am to 12:30 pm. Please meet the class teacher.',
        audience: 'parents',
        pinned: true,
      },
      {
        title: 'Winter uniform from Monday',
        body: 'Students will wear the winter uniform (navy blazer and sweater) from Monday.',
        audience: 'parents',
      },
      {
        title: 'Staff meeting on Friday at 2 pm',
        body: 'Agenda: annual day planning, Term 2 syllabus split, invigilation duties.',
        audience: 'all',
      },
      {
        title: 'Class 8: science exhibition models',
        body: 'Bring your working model by 9 am on the day of the exhibition.',
        audience: 'sections',
        audienceSections: [s8A, cls('8').sections.find((s) => s.name === 'B')!.id],
      },
    ];
    for (const nt of notices)
      await soft(`notice ${nt.title}`, () =>
        api('office', 'POST', '/notices', { ...nt, publish: true }),
      );
    await soft('draft notice', () =>
      api('office', 'POST', '/notices', {
        title: 'Annual day: volunteers needed',
        body: 'Parents who would like to help on annual day, please tell the class teacher.',
        audience: 'parents',
        publish: false,
      }),
    );
    // ---------- SMS & email to parents ----------
    await soft('sms templates and messages', async () => {
      const holiday = await api('office', 'POST', '/notices/messages/templates', {
        name: 'School closed',
        dltTemplateId: '1107170012345678901',
        senderId: 'GRKLSC',
        body: 'Dear parent, the school is closed on {#var#} for {#var#}. Classes resume the next day. - {#var#}',
      });
      await api('office', 'POST', '/notices/messages/templates', {
        name: 'PTM reminder',
        dltTemplateId: '1107170012345678902',
        senderId: 'GRKLSC',
        body: 'Dear parent, the parent-teacher meeting for {#var#} ({#var#}) is on {#var#}. Please meet the class teacher. - {#var#}',
      });
      const sent = await api('office', 'POST', '/notices/messages', {
        channel: 'sms',
        audience: 'parents',
        templateId: holiday.id,
        slots: [
          { kind: 'text', value: 'Monday' },
          { kind: 'text', value: 'Guru Nanak Jayanti' },
          { kind: 'school_name' },
        ],
      });
      // Wait for the (in-memory) sends to finish before the shots.
      for (let i = 0; i < 100; i++) {
        const m = await api('office', 'GET', `/notices/messages/${sent.message.id}`);
        if (m.status === 'done') break;
        await new Promise((r) => setTimeout(r, 100));
      }
      // The demo school sends on its own accounts (the console's school setup).
      await db.message.updateMany({ where: { schoolId: school.id }, data: { account: 'school' } });
      await db.platformService.create({
        data: {
          schoolId: school.id,
          kind: 'sms',
          settings: { url: 'https://sms.example.in/send' },
        },
      });
      await soft('demo email account', () =>
        db.platformService.create({
          data: {
            schoolId: school.id,
            kind: 'email',
            settings: {
              host: 'smtp.example.in',
              port: 465,
              secure: true,
              user: 'office@example.in',
              from: `"${DEMO_SCHOOL}" <office@example.in>`,
            },
            secret: Services.seal(ctx.secrets, 'demo-only'),
          },
        }),
      );
      await ctx.services.reload();
    });

    // A few parents have read the first notice.
    const events = [
      {
        title: 'Parent–teacher meeting',
        category: 'ptm',
        startDate: addDays(today, 6),
        startTime: '09:30',
        endTime: '12:30',
        location: 'Classrooms',
      },
      {
        title: 'Inter-house sports day',
        category: 'sports',
        startDate: addDays(today, 12),
        location: 'School ground',
      },
      {
        title: 'Science exhibition',
        category: 'cultural',
        startDate: addDays(today, 9),
        startTime: '10:00',
        endTime: '13:00',
        location: 'Main hall',
      },
      {
        title: 'Staff meeting',
        category: 'meeting',
        audience: 'staff',
        startDate: addDays(today, 4),
        startTime: '14:00',
        endTime: '15:00',
        location: 'Staff room',
      },
      {
        title: 'Annual day',
        category: 'celebration',
        startDate: addDays(today, 20),
        startTime: '17:00',
        endTime: '20:00',
        location: 'Auditorium',
      },
    ];
    for (const e of events)
      await soft(`event ${e.title}`, () => api('office', 'POST', '/events', e));

    // ---------- Fees ----------
    const head = async (name: string, frequency: string) =>
      (await api('accountant', 'POST', '/fees/heads', { name, frequency })).id as string;
    const tuition = await head('Tuition fee', 'monthly');
    const computer = await head('Computer fee', 'quarterly');
    const exam = await head('Exam fee', 'half_yearly');
    const annual = await head('Annual charges', 'annual');
    for (const c of classes) {
      const k = Number(c.name);
      await api('accountant', 'PUT', `/fees/structures/${c.id}`, {
        items: [
          { headId: tuition, amountPaise: (1800 + k * 150) * 100 },
          { headId: computer, amountPaise: 900 * 100 },
          { headId: exam, amountPaise: (600 + k * 25) * 100 },
          { headId: annual, amountPaise: 4500 * 100 },
        ],
      });
    }
    const inst: string[] = [];
    for (const [name, due] of [
      ['Quarter 1', `${y}-04-10`],
      ['Quarter 2', `${y}-07-10`],
      ['Quarter 3', `${y}-10-10`],
      ['Quarter 4', `${y + 1}-01-10`],
    ] as const)
      inst.push(
        (await api('accountant', 'POST', '/fees/installments', { yearId, name, dueOn: due })).id,
      );
    const plan = (counts: number[]) =>
      counts.flatMap((periods, i) => (periods ? [{ installmentId: inst[i]!, periods }] : []));
    await api('accountant', 'PUT', `/fees/plan/${tuition}`, {
      yearId,
      installments: plan([3, 3, 3, 3]),
    });
    await api('accountant', 'PUT', `/fees/plan/${computer}`, {
      yearId,
      installments: plan([1, 1, 1, 1]),
    });
    await api('accountant', 'PUT', `/fees/plan/${exam}`, {
      yearId,
      installments: plan([0, 1, 0, 1]),
    });
    await api('accountant', 'PUT', `/fees/plan/${annual}`, {
      yearId,
      installments: plan([1, 0, 0, 0]),
    });
    // Transport fees (transport slice 3): one monthly head charged per rider by Transport.
    await soft('transport head', async () => {
      const bus = (
        await api('accountant', 'POST', '/fees/heads', {
          name: 'Transport',
          frequency: 'monthly',
          source: 'transport',
        })
      ).id as string;
      await api('accountant', 'PUT', `/fees/plan/${bus}`, {
        yearId,
        installments: plan([3, 3, 3, 3]),
      });
    });
    // Hostel fees (hostel slice 2): one monthly head charged per boarder by Hostel.
    await soft('hostel head', async () => {
      const h = (
        await api('accountant', 'POST', '/fees/heads', {
          name: 'Hostel fee',
          frequency: 'monthly',
          source: 'hostel',
        })
      ).id as string;
      await api('accountant', 'PUT', `/fees/plan/${h}`, {
        yearId,
        installments: plan([3, 3, 3, 3]),
      });
    });
    await soft('late fine', () =>
      api('principal', 'PUT', '/fees/settings', {
        concessionApproval: true,
        concessionStacking: 'stack',
        lateFine: {
          kind: 'per_day',
          amountPaise: 1000,
          graceDays: 10,
          capPaise: 50000,
          exemptKinds: ['rte'],
        },
      }),
    );

    // Concessions: two approved, one waiting.
    const conc = async (
      studentId: string,
      kind: string,
      value: number,
      reason: string,
      approve: boolean,
    ) => {
      const c = await api('accountant', 'POST', '/fees/concessions', {
        studentId,
        yearId,
        kind,
        mode: 'percent',
        value,
        headIds: [tuition],
        reason,
      });
      if (approve)
        await api('principal', 'POST', `/fees/concessions/${c.id}/decide`, {
          decision: 'approve',
          note: 'Verified',
        });
    };
    await soft('concessions', async () => {
      await conc(roster[s8A]![4]!, 'sibling', 1000, 'Elder brother in Class 10', true);
      await conc(roster[s6A]![2]!, 'staff_ward', 5000, 'Child of a teacher', true);
      await conc(roster[s6B]![5]!, 'merit', 2500, 'First in Class 5 last year', false);
    });

    for (const id of inst.slice(0, 3))
      await api('accountant', 'POST', `/fees/installments/${id}/raise`);

    // Most families have paid; some are behind. Today's counter takes every mode.
    const all = Object.values(roster).flat();
    const MODES = [
      'cash',
      'upi',
      'cash',
      'card',
      'cash',
      'upi',
      'cheque',
      'bank_transfer',
    ] as const;
    let p = 0;
    let receiptId = '';
    let cashPayer = '';
    let dueStudent = '';
    for (const studentId of all) {
      const fees = await api(
        'accountant',
        'GET',
        `/fees/students/${studentId}/dues?yearId=${yearId}`,
      ).catch(() => null);
      const owed = (fees?.balancePaise ?? 0) as number;
      if (owed <= 0) continue;
      const r = rnd();
      const share = r < 0.12 ? 0 : r < 0.3 ? 0.66 : 1; // ~12 % pay nothing yet
      if (share < 1 && !dueStudent) dueStudent = studentId;
      if (!share) continue;
      const amount = Math.round((owed * share) / 100) * 100;
      const mode = MODES[p++ % MODES.length]!;
      await soft('payment', async () => {
        const paid = await api(p % 3 ? 'accountant' : 'office', 'POST', '/fees/payments', {
          studentId,
          yearId,
          amountPaise: amount,
          mode,
          idempotencyKey: randomUUID(),
          ...(mode === 'upi' ? { reference: `5120${String(10000000 + p)}` } : {}),
          ...(mode === 'card' ? { reference: `CARD-${1000 + p}` } : {}),
          ...(mode === 'bank_transfer' ? { reference: `NEFT${String(900000 + p)}` } : {}),
          ...(mode === 'cheque'
            ? { reference: String(700100 + p), bankName: 'SBI', instrumentDate: today }
            : {}),
        });
        if (!receiptId && mode === 'cash') {
          receiptId = paid.id;
          cashPayer = studentId;
        }
      });
    }

    // ---------- Exams: Term 1 for Class 8-A, published ----------
    let hyId = '';
    let resultId = '';
    await soft('exams', async () => {
      await api('office', 'POST', '/exams/grade-scales', {
        name: GRADE_PRESETS[0]!.name,
        bands: GRADE_PRESETS[0]!.bands,
        isDefault: true,
      }).catch(() =>
        api('office', 'POST', '/exams/grade-scales', {
          name: GRADE_PRESETS[0]!.name,
          bands: GRADE_PRESETS[0]!.bands,
        }),
      );
      const areas = (await api('office', 'POST', '/exams/co-scholastic/starters')).data as Array<{
        id: string;
        name: string;
        grades: object[];
      }>;
      for (const a of areas)
        await api('office', 'PUT', `/exams/co-scholastic/${a.id}`, {
          name: a.name,
          grades: a.grades,
          classNames: ['8'],
        });
      await api('principal', 'PUT', '/exams/report-cards/settings', {
        showAttendance: true,
        showRemarks: true,
        showRank: true,
        signature: 'lines',
      });
      const SUBS = ['ENG', 'MATH', 'SCI', 'SST'] as const;
      const TEACHER: Record<(typeof SUBS)[number], Who> = {
        ENG: 'kavya',
        MATH: 'meena',
        SCI: 'ravi',
        SST: 'sunil',
      };
      const exams: Record<string, string> = {};
      const papers: Record<string, string> = {};
      for (const [key, name, kind, from, max, pass] of [
        ['UT1', 'Unit Test 1', 'unit_test', -70, 20, 7],
        ['HY', 'Half-yearly', 'term', -30, 80, 27],
        ['UT3', 'Unit Test 3', 'unit_test', 10, 20, 7],
      ] as const) {
        exams[key] = (
          await api('office', 'POST', '/exams', {
            yearId,
            name,
            kind,
            startsOn: addDays(today, from),
            endsOn: addDays(today, from + 9),
          })
        ).id;
        // Papers go on the exam's first school days.
        const closed = new Set(
          (
            (await api('office', 'GET', `/exams/${exams[key]}`)).closedDays as Array<{
              date: string;
            }>
          ).map((d) => d.date),
        );
        const openDays = Array.from({ length: 10 }, (_, i) => addDays(today, from + i)).filter(
          (d) => !closed.has(d),
        );
        for (const c of [cls('8'), cls('6')]) {
          const ds = await api('office', 'PUT', `/exams/${exams[key]}/classes/${c.id}/papers`, {
            papers: SUBS.map((s, i) => ({
              subjectId: sub[s],
              date: openDays[i]!,
              startTime: '09:30',
              durationMinutes: key === 'HY' ? 180 : 60,
              maxMarks: max,
              passMarks: pass,
              ...(key === 'HY' && s === 'SCI'
                ? {
                    parts: [
                      { name: 'Theory', maxMarks: 56 },
                      { name: 'Practical', maxMarks: 24 },
                    ],
                  }
                : {}),
            })),
          });
          if (c.name === '8')
            for (const pp of ds.papers as Array<{ id: string; subjectId: string }>)
              papers[`${key}:${SUBS.find((s) => sub[s] === pp.subjectId)}`] = pp.id;
        }
        await api('office', 'POST', `/exams/${exams[key]}/publish`);
      }
      // Marks: steady, a few weak, one absent; each teacher enters and submits, Kavya checks, the principal locks.
      for (const sec of [s8A, s8B]) {
        const kids = roster[sec]!;
        const ability = kids.map((_, i) => 0.45 + ((i * 37) % 50) / 100);
        for (const e of ['UT1', 'HY'] as const)
          for (const s of SUBS) {
            const max = e === 'UT1' ? 20 : 80;
            const marks = kids.map((studentId, i) => {
              const a = Math.min(0.98, ability[i]! + (rnd() - 0.5) * 0.15);
              if (e === 'UT1' && s === 'MATH' && i === 7)
                return { studentId, marks: null, code: 'AB' };
              if (e === 'HY' && s === 'SCI')
                return {
                  studentId,
                  marks: null,
                  code: null,
                  parts: [
                    { part: 0, marks: Math.round(a * 56), code: null },
                    { part: 1, marks: Math.round(Math.min(1, a + 0.1) * 24), code: null },
                  ],
                };
              return { studentId, marks: Math.round(a * max), code: null };
            });
            const url = `/exams/papers/${papers[`${e}:${s}`]}/sections/${sec}`;
            await api(TEACHER[s], 'PUT', `${url}/marks`, { marks });
            await api(TEACHER[s], 'POST', `${url}/status`, { action: 'submit' });
            await api('kavya', 'POST', `${url}/status`, { action: 'check' });
            await api('principal', 'POST', `${url}/status`, { action: 'lock' });
          }
      }
      const kids = roster[s8A]!;
      hyId = exams.HY!;
      const result = await api('office', 'POST', '/exams/results', {
        yearId,
        name: 'Term 1',
        parts: [
          { examIds: [exams.UT1], weight: 20 },
          { examIds: [exams.HY], weight: 80 },
        ],
      });
      const REMARKS = [
        'Works steadily and takes part in class.',
        'A careful worker. Keep reading every day.',
        'Good effort; practise maths a little more.',
        'Bright and curious, helps classmates.',
      ];
      resultId = result.id;
      await api('kavya', 'PUT', `/exams/results/${result.id}/sections/${s8A}/remarks`, {
        remarks: kids.map((studentId, i) => ({ studentId, remark: REMARKS[i % REMARKS.length] })),
      });
      const cosch = await api(
        'kavya',
        'GET',
        `/exams/results/${result.id}/sections/${s8A}/co-scholastic`,
      );
      await api('kavya', 'PUT', `/exams/results/${result.id}/sections/${s8A}/co-scholastic`, {
        grades: kids.flatMap((studentId, i) =>
          (cosch.areas as Array<{ id: string }>).map((a, j) => ({
            studentId,
            areaId: a.id,
            grade: ['A', 'A', 'B', 'C'][(i + j) % 4],
          })),
        ),
      });
      await api('principal', 'POST', `/exams/results/${result.id}/classes/${cls('8').id}/publish`, {
        action: 'publish',
      });
    });

    // ---------- Timetable: bells, Class 8's week, a draft for winter timings ----------
    await soft('timetable', async () => {
      // The first bell makes the year's first version, in use from the start of the year.
      await api('office', 'POST', '/timetable/bell-schedules', SAMPLE_BELL_SCHEDULE);
      const p = (name: string, start: string, end: string, kind = 'period') => ({
        name,
        kind,
        start,
        end,
      });
      await api('office', 'POST', '/timetable/bell-schedules', {
        name: 'Primary',
        classNames: ['1', '2', '3', '4', '5'],
        plans: [
          {
            weekdays: [1, 2, 3, 4, 5, 6],
            periods: [
              p('Assembly', '08:00', '08:15', 'break'),
              p('Period 1', '08:15', '08:50'),
              p('Period 2', '08:50', '09:25'),
              p('Period 3', '09:25', '10:00'),
              p('Tiffin', '10:00', '10:30', 'break'),
              p('Period 4', '10:30', '11:05'),
              p('Period 5', '11:05', '11:40'),
            ],
          },
        ],
      });
      const list = await api('office', 'GET', '/timetable/versions');
      const first = list.data[0] as { id: string; startsOn: string };
      await api('office', 'PUT', `/timetable/versions/${first.id}`, {
        name: 'Term 1',
        startsOn: first.startsOn,
      });

      const bells = await api('office', 'GET', `/timetable/bell-schedules?versionId=${first.id}`);
      const regular = (bells.data as BellSchedule[]).find((b) => b.name === 'Regular')!;
      const TEACHER: Record<(typeof SUBJ)[number][0], string> = {
        ENG: staffIds.Kavya!,
        MATH: staffIds.Meena!,
        SCI: staffIds.Ravi!,
        SST: staffIds.Sunil!,
        HIN: staffIds.Rekha!,
        ODI: staffIds.Priya!,
        CS: staffIds.Amit!,
      };
      // 8-B runs three subjects behind 8-A, so no teacher is in two rooms at once.
      const ORDER = ['ENG', 'MATH', 'SCI', 'SST', 'HIN', 'ODI', 'CS', 'MATH'] as const;
      const cell = (sectionId: string, weekday: number, periodId: string, lessons: object[]) =>
        api('office', 'PUT', `/timetable/sections/${sectionId}/cells`, {
          versionId: first.id,
          weekday,
          periodId,
          lessons,
        });
      for (const plan of regular.plans) {
        const periods = plan.periods.filter((x) => x.kind === 'period');
        for (const weekday of plan.weekdays)
          for (const [i, per] of periods.entries()) {
            // Saturday's last period: Class 8 together, split into Hindi and Odia groups.
            if (weekday === 6 && i === periods.length - 1) {
              await cell(s8A, weekday, per.id, [
                {
                  subjectId: sub.HIN,
                  teacherId: TEACHER.HIN,
                  group: 'Hindi',
                  sectionIds: [s8A, s8B],
                },
                {
                  subjectId: sub.ODI,
                  teacherId: TEACHER.ODI,
                  group: 'Odia',
                  sectionIds: [s8A, s8B],
                },
              ]);
              continue;
            }
            for (const [sectionId, shift] of [
              [s8A, 0],
              [s8B, 3],
            ] as const) {
              const code = ORDER[(i + weekday + shift) % ORDER.length]!;
              await cell(sectionId, weekday, per.id, [
                { subjectId: sub[code], teacherId: TEACHER[code], sectionIds: [sectionId] },
              ]);
            }
          }
      }

      // Winter timings: a draft copy of Term 1 with every period 15 minutes later.
      const winter = await api('office', 'POST', '/timetable/versions', {
        name: 'Winter timings',
        copyFromId: first.id,
      });
      const wb = await api('office', 'GET', `/timetable/bell-schedules?versionId=${winter.id}`);
      for (const b of wb.data as BellSchedule[])
        await api('office', 'PUT', `/timetable/bell-schedules/${b.id}`, {
          name: b.name,
          classNames: b.classNames,
          isDefault: b.isDefault,
          plans: b.plans.map((pl) => ({
            ...pl,
            periods: pl.periods.map((x) => ({
              ...x,
              start: fromMinutes(toMinutes(x.start) + 15),
              end: fromMinutes(toMinutes(x.end) + 15),
            })),
          })),
        });
    });

    const libIds = new Map<string, string>();
    await soft('library', async () => {
      const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n').toString(
        'base64',
      );
      const items = [
        [
          'office',
          'School syllabus 2026-27',
          'other',
          null,
          { schoolWide: true, classIds: [], sectionIds: [] },
          true,
          null,
        ],
        [
          'meena',
          'Chapter 4 notes: Fractions',
          'notes',
          'MATH',
          { schoolWide: false, classIds: [], sectionIds: [s8A] },
          false,
          null,
        ],
        [
          'meena',
          'Fractions practice worksheet',
          'worksheet',
          'MATH',
          { schoolWide: false, classIds: [], sectionIds: [s8A] },
          false,
          null,
        ],
        [
          'kavya',
          'Reading aloud: The Necklace',
          'video',
          'ENG',
          { schoolWide: false, classIds: [], sectionIds: [s8A] },
          false,
          'https://ncert.nic.in/textbook.php',
        ],
      ] as const;
      for (const [who, title, category, subject, audience, viewOnly, url] of items) {
        const r = await api(who, 'POST', '/library/resources', {
          title,
          category,
          subjectId: subject ? sub[subject] : null,
          audience,
          viewOnly,
          ...(url ? { url } : { file: { fileName: `${title.split(':')[0]}.pdf`, data: pdf } }),
        });
        await api(who, 'POST', `/library/resources/${r.id}/publish`);
        libIds.set(title, r.id);
      }
    });

    await soft('homework', async () => {
      for (const [who, subject, title, details, due] of [
        [
          'meena',
          'MATH',
          'Exercise 4.2, questions 1–10',
          'Show your working. Use the ruled notebook.',
          1,
        ],
        [
          'kavya',
          'ENG',
          'Read chapter 3 and write a summary',
          'About 150 words, in your own words.',
          3,
        ],
        ['ravi', 'SCI', 'Draw and label a plant cell', null, 5],
      ] as const) {
        const hw = await api(who, 'POST', '/homework', {
          sectionId: s8A,
          subjectId: sub[subject],
          title,
          details,
          dueOn: addDays(today, due),
        });
        // Aarav's parent has already handed in the maths.
        if (subject === 'MATH') {
          // Meena linked her library notes and worksheet to it (homework slice 4).
          for (const t of ['Chapter 4 notes: Fractions', 'Fractions practice worksheet']) {
            const resourceId = libIds.get(t);
            if (resourceId)
              await api('meena', 'POST', `/homework/${hw.id}/resources`, { resourceId });
          }
          const url = `/homework/children/${aarav}/${hw.id}/hand-in`;
          await api('parent', 'PUT', url, {
            text: 'Q1 3/4 · Q2 5/6 · Q3 1/2. Working is in the notebook.',
          });
          await api('parent', 'POST', `${url}/submit`);
          await api('meena', 'PUT', `/homework/${hw.id}/hand-ins/${aarav}/review`, {
            mark: 'well_done',
            remark: 'Neat working, Aarav. Check Q3 once more.',
          });
        }
      }
    });

    await soft('leave', async () => {
      const types = (await api('office', 'POST', '/leave/types/starters')).data as Array<{
        id: string;
        name: string;
      }>;
      const id = (name: string) => types.find((x) => x.name === name)!.id;
      let mon = addDays(today, 3);
      while (new Date(`${mon}T00:00:00Z`).getUTCDay() !== 1) mon = addDays(mon, 1);
      // Ravi was off sick last week (approved); Meena and Kavya are waiting for the principal.
      const sick = await api('ravi', 'POST', '/leave/requests', {
        typeId: id('Sick leave'),
        fromDate: addDays(mon, -7),
        toDate: addDays(mon, -6),
        reason: 'Fever.',
      });
      await api('principal', 'POST', `/leave/requests/${sick.id}/approve`, {
        note: 'Get well soon',
      });
      // Substitutes (timetable slice 5): cover Ravi's first two periods of his sick day.
      const sickDay = addDays(mon, -7);
      const board = await api('office', 'GET', `/timetable/cover?date=${sickDay}`);
      const ravi = (
        board.away as Array<{ staff: { name: string }; periods: Array<{ lessonId: string }> }>
      ).find((a) => a.staff.name.startsWith('Ravi'));
      for (const [i, p] of (ravi?.periods ?? []).slice(0, 2).entries()) {
        const free = await api(
          'office',
          'GET',
          `/timetable/cover/free?date=${sickDay}&lessonId=${p.lessonId}`,
        );
        const pick = (free.data as Array<{ id: string }>)[i];
        if (pick)
          await api('office', 'PUT', '/timetable/cover', {
            date: sickDay,
            lessonId: p.lessonId,
            substituteId: pick.id,
            reason: 'leave',
            note: i === 0 ? 'Chapter 4 worksheet is on the desk' : null,
          });
      }
      await api('meena', 'POST', '/leave/requests', {
        typeId: id('Casual leave'),
        fromDate: mon,
        toDate: addDays(mon, 1),
        reason: 'Sister’s wedding.',
      });
      await api('kavya', 'POST', '/leave/requests', {
        typeId: id('Casual leave'),
        fromDate: addDays(mon, 3),
        toDate: addDays(mon, 3),
        halfDay: 'second',
        reason: 'Bank work.',
      });
    });

    await soft('diary', async () => {
      // Yesterday's page, published, with one line corrected afterwards (shows Edited).
      const write = (
        who: Who,
        date: string,
        kind: string,
        subject: keyof typeof sub | null,
        text: string,
      ) =>
        api(who, 'POST', '/diary/lines', {
          sectionId: s8A,
          date,
          kind,
          subjectId: subject ? sub[subject] : null,
          text,
        });
      const y = addDays(today, -1);
      await write('meena', y, 'classwork', 'MATH', 'Fractions: equivalent fractions, page 40.');
      const p = await write('kavya', y, 'reminder', null, 'Library books are due back on Friday.');
      await api('kavya', 'POST', `/diary/pages/${p.id}/publish`);
      const maths = p.lines.find((l: { subjectId: string | null }) => l.subjectId === sub.MATH);
      if (maths)
        await api('meena', 'PATCH', `/diary/lines/${maths.id}`, {
          text: 'Fractions: equivalent fractions, pages 40–41.',
        });
      // Today's page: subject teachers have written; Kavya adds hers and publishes.
      await write(
        'meena',
        today,
        'classwork',
        'MATH',
        'Chapter 4: like and unlike fractions, page 42. We solved examples 1–4 together.',
      );
      await write(
        'ravi',
        today,
        'classwork',
        'SCI',
        'The cell: parts of a plant cell under the microscope.',
      );
      await write(
        'kavya',
        today,
        'classwork',
        'ENG',
        'Read “The Necklace” aloud and discussed the ending.',
      );
      await write(
        'kavya',
        today,
        'reminder',
        null,
        'Bring the art kit and an old newspaper tomorrow.',
      );
      const t = await write(
        'kavya',
        today,
        'remark',
        null,
        'A lively day: the class asked good questions in Science.',
      );
      await api('kavya', 'POST', '/diary/notes', {
        sectionId: s8A,
        date: today,
        studentIds: [aarav],
        text: 'Aarav read the poem beautifully in assembly today.',
      });
      await api('kavya', 'POST', `/diary/pages/${t.id}/ack`, { ask: true });
      await api('kavya', 'POST', `/diary/pages/${t.id}/publish`);
      // Aarav's parent has confirmed today's page.
      await api('parent', 'POST', `/diary/children/${aarav}/pages/${t.id}/seen`);
    });

    await soft('admissions', async () => {
      // Next year's classes, and enquiries and applications for them at every stage.
      const next = await api('admin', 'POST', '/academic-years', {
        label: `${y + 1}-${String((y + 2) % 100).padStart(2, '0')}`,
        startDate: `${y + 1}-04-01`,
        endDate: `${y + 2}-03-31`,
      });
      await api('admin', 'POST', '/academics/classes/quick-setup', {
        yearId: next.id,
        classes: ['1', '2', '6', '9'].map((name) => ({ name, sections: ['A'] })),
      });
      const cls = (await api('admin', 'GET', `/academics/classes?yearId=${next.id}`))
        .data as Array<{
        id: string;
        name: string;
      }>;
      const classOf = (n: string) => cls.find((c) => c.name === n)!.id;
      await api('principal', 'PUT', '/admissions/seats', {
        yearId: next.id,
        classes: [
          { classId: classOf('1'), seats: 40, test: true, formFeePaise: 50_000, rteSeats: 10 },
          { classId: classOf('2'), seats: 5, test: false, formFeePaise: 50_000 },
          { classId: classOf('6'), seats: 1, test: false, formFeePaise: 75_000 },
          { classId: classOf('9'), seats: null, test: true, formFeePaise: null },
        ],
      });
      const apps: Array<[string, string, string, string, string, string[]]> = [
        ['Ishita', 'Panda', '1', 'Rashmi Panda', '9437000101', ['applied', 'test', 'offered']],
        ['Kabir', 'Sahoo', '1', 'Manoj Sahoo', '9437000102', ['applied', 'test']],
        ['Anaya', 'Rath', '1', 'Priya Rath', '9437000103', []],
        ['Vihaan', 'Dash', '2', 'Sanjay Dash', '9437000104', ['applied']],
        ['Saanvi', 'Mohanty', '6', 'Lipika Mohanty', '9437000105', ['applied', 'waitlisted']],
        [
          'Arjun',
          'Behera',
          '6',
          'Ramesh Behera',
          '9437000106',
          ['applied', 'offered', 'withdrawn'],
        ],
        ['Diya', 'Nayak', '9', 'Smita Nayak', '9437000107', ['applied']],
        // An RTE seat allotted by the state (RTE slice 2).
        ['Reyansh', 'Jena', '1', 'Kalpana Jena', '9437000108', ['applied', 'offered']],
      ];
      for (const [firstName, lastName, cl, guardianName, guardianPhone, moves] of apps) {
        const a = await api('office', 'POST', '/admissions/applications', {
          yearId: next.id,
          classId: classOf(cl),
          firstName,
          lastName,
          guardianName,
          guardianRelation: 'mother',
          guardianPhone,
          source: moves.length ? 'walk_in' : 'phone',
          ...(firstName === 'Reyansh'
            ? { rte: true, rteRef: 'RTE/OD/2026/04417', rteAllottedOn: addDays(today, -3) }
            : {}),
        });
        for (const stage of moves)
          await api('office', 'POST', `/admissions/applications/${a.id}/stage`, {
            stage,
            ...(stage === 'test' ? { note: 'Interview on Saturday at 10 am' } : {}),
            ...(stage === 'withdrawn' ? { note: 'Family moving to Pune' } : {}),
          });
        // Form fees taken at the counter (slice 6) for those who applied in person.
        // (Class 9 has no form fee.)
        if (moves.length && !moves.includes('withdrawn') && cl !== '9' && firstName !== 'Reyansh')
          await api('office', 'POST', `/admissions/applications/${a.id}/form-fee`, {
            mode: firstName === 'Kabir' ? 'upi' : 'cash',
            idempotencyKey: randomUUID(),
          });
      }
      // The online form is open for next year.
      await api('principal', 'PUT', '/admissions/form', {
        enabled: true,
        yearId: next.id,
        intro:
          'Admissions are open till 31 January. Bring the birth certificate and two photos when the school calls you.',
        consentText: null,
      });
      // Ishita's parents accepted: admitted into next year's Class 1-A.
      const opts = await api('office', 'GET', '/admissions/options');
      const c1 = opts.years
        .find((x: { id: string }) => x.id === next.id)
        .classes.find((c: { id: string }) => c.id === classOf('1'));
      const [ishita] = (
        await api('office', 'GET', `/admissions/applications?yearId=${next.id}&q=ishita`)
      ).data;
      await api('office', 'POST', `/admissions/applications/${ishita.id}/admit`, {
        sectionId: c1.sections[0].id,
        gender: 'female',
        dob: `${y - 5}-08-14`,
      });
    });

    // Certificates: one issued by the principal, two waiting for her (certificates slice 1).
    let certId = '';
    let tcId = '';
    let feeCertId = '';
    await soft('certificates', async () => {
      certId = (
        await api('principal', 'POST', '/certificates', {
          studentId: aarav,
          type: 'bonafide',
          purpose: 'Opening a savings bank account',
          issueNow: true,
        })
      ).id;
      await api('office', 'POST', '/certificates', {
        studentId: roster[s8A]![1]!,
        type: 'bonafide',
        purpose: 'Passport application',
      });
      await api('office', 'POST', '/certificates', {
        studentId: roster[s6A]![0]!,
        type: 'character',
        conduct: 'excellent',
        remark: 'A dependable class monitor',
      });
      // A TC issued by the principal (the student is marked Left).
      const tc = await api('principal', 'POST', '/certificates', {
        studentId: roster[s6B]![1]!,
        type: 'tc',
        conduct: 'very_good',
        remark: 'Regular and punctual',
        leftOn: today,
        tc: {
          reason: 'Parents moving to Pune',
          lastExam: 'Half-yearly exam: passed',
          promotion: 'na',
          applicationDate: today,
          ncc: 'Scouts',
          games: 'Football, school choir',
        },
        issueNow: true,
        duesReason: 'Parents will pay at the office on the last day',
      });
      tcId = tc.id;
    });
    await soft('fee certificate', async () => {
      // For the student who paid cash at the counter, tuition heads as the app suggests them.
      const fy = financialYearOf(todayIst());
      const pv = await api(
        'office',
        'GET',
        `/certificates/preview?studentId=${cashPayer}&type=fee&fy=${fy}`,
      );
      const tuitionHeadIds = (pv.content.fee.heads as Array<{ headId: string; tuition: boolean }>)
        .filter((h) => h.tuition)
        .map((h) => h.headId);
      feeCertId = (
        await api('principal', 'POST', '/certificates', {
          studentId: cashPayer,
          type: 'fee',
          fee: { fy, tuitionHeadIds },
          issueNow: true,
        })
      ).id;
    });

    // RTE: tuition covered, three students on RTE seats, one concession approved (rte slice 1).
    await soft('rte', async () => {
      await api('principal', 'PUT', '/rte/settings', { headIds: [tuition] });
      const seats: Array<[string, number, string]> = [
        [roster[s6A]![5]!, -400, 'RTE/2025/0412'],
        [roster[s6A]![6]!, -400, 'RTE/2025/0415'],
        [roster[s8A]![7]!, -760, 'RTE/2024/0208'],
      ];
      for (const [studentId, days, allotmentRef] of seats) {
        const d = new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
        await api('office', 'POST', '/rte', { studentId, allottedOn: d, allotmentRef });
      }
      const pending = await api('principal', 'GET', '/fees/concessions?status=pending');
      const rteOne = (pending.data as Array<{ id: string; kind: string }>).find(
        (c) => c.kind === 'rte',
      );
      if (rteOne)
        await api('principal', 'POST', `/fees/concessions/${rteOne.id}/decide`, {
          decision: 'approve',
        });

      // Reimbursement (rte slice 3): the state's rate, a claim sent and part paid, a draft.
      await api('principal', 'PUT', '/rte/rates', { yearId, defaultPaise: 1_250_000, classes: [] });
      const first = await api('office', 'POST', '/rte/claims', {
        yearId,
        name: 'First installment',
      });
      const sentOn = addDays(today, -40);
      await api('office', 'POST', `/rte/claims/${first.id}/submit`, {
        submittedOn: sentOn,
        reference: 'RTE-PORTAL/2026/1183',
      });
      await api('accountant', 'POST', `/rte/claims/${first.id}/payments`, {
        receivedOn: addDays(today, -12),
        amountPaise: Math.round(first.totalPaise / 2),
        reference: 'PFMS UTR 5521098834',
      });
      await api('office', 'POST', '/rte/claims', { yearId, name: 'Second installment' });

      // Scholarships (rte slice 4): two schemes, students at different steps.
      const preMatric = await api('office', 'POST', '/rte/schemes', {
        name: 'Pre-matric scholarship (state)',
        giver: 'state',
        amountPaise: 300_000,
        applyBy: addDays(today, 20),
        paysTo: 'parent',
      });
      const merit = await api('office', 'POST', '/rte/schemes', {
        name: 'Green Valley Trust merit award',
        giver: 'trust',
        amountPaise: 500_000,
        paysTo: 'school',
      });
      const kids: Array<[string, string, string, string[]]> = [
        [roster[s6A]![5]!, preMatric.id, 'OD/PM/26/10441', ['verified', 'sanctioned', 'received']],
        [roster[s6A]![6]!, preMatric.id, 'OD/PM/26/10458', ['verified', 'sanctioned']],
        [roster[s6A]![2]!, preMatric.id, 'OD/PM/26/10502', ['verified']],
        [roster[s8A]![7]!, preMatric.id, 'OD/PM/26/09987', []],
        [roster[s8A]![1]!, merit.id, 'GVT-2026-04', ['sanctioned']],
        [roster[s6A]![3]!, preMatric.id, 'OD/PM/26/10513', ['rejected']],
      ];
      for (const [studentId, schemeId, applicationNo, steps] of kids) {
        const sc = await api('office', 'POST', '/rte/scholarships', {
          schemeId,
          studentId,
          yearId,
          appliedOn: addDays(today, -45),
          applicationNo,
        });
        for (const to of steps) {
          if (to === 'received')
            await api('accountant', 'POST', `/rte/scholarships/${sc.id}/receive`, {
              receivedOn: addDays(today, -3),
              amountPaise: 300_000,
              paidTo: 'parent',
              reference: 'DBT 2026112844',
            });
          else
            await api('office', 'POST', `/rte/scholarships/${sc.id}/move`, {
              to,
              on: addDays(today, to === 'verified' ? -30 : -15),
              ...(to === 'sanctioned'
                ? { amountPaise: schemeId === merit.id ? 500_000 : 300_000 }
                : {}),
              ...(to === 'rejected' ? { reason: 'Income certificate missing' } : {}),
            });
        }
      }
    });

    await soft('transport', async () => {
      // Transport (slice 1): two buses and a van, three routes with stops, a fare per stop.
      const vehicles: Record<string, string> = {};
      for (const v of [
        {
          number: 'MH12 KT 4521',
          kind: 'bus',
          seats: 42,
          driverName: 'Ramesh Pawar',
          driverPhone: '9822011111',
          attendantName: 'Sunita More',
          attendantPhone: '9822022222',
        },
        {
          number: 'MH12 KT 4522',
          kind: 'bus',
          seats: 36,
          driverName: 'Iqbal Shaikh',
          driverPhone: '9822033333',
          attendantName: 'Lata Jadhav',
          attendantPhone: '9822044444',
        },
        {
          number: 'MH12 QW 0917',
          kind: 'van',
          seats: 14,
          driverName: 'Santosh Gaikwad',
          driverPhone: '9822055555',
        },
      ])
        vehicles[v.number] = (await api('office', 'POST', '/transport/vehicles', v)).id;
      const routes: Array<[string, string, Array<[string, string, string, number]>]> = [
        [
          'Route 1 – Station side',
          'MH12 KT 4521',
          [
            ['Railway Station', '07:00', '14:50', 140000],
            ['Shivaji Chowk', '07:08', '14:42', 130000],
            ['Market Yard', '07:15', '14:35', 120000],
            ['Kothrud Depot', '07:24', '14:26', 110000],
            ['Ganesh Nagar', '07:32', '14:18', 90000],
          ],
        ],
        [
          'Route 2 – Hill road',
          'MH12 KT 4522',
          [
            ['Hill View Society', '07:05', '14:45', 130000],
            ['Lake Road', '07:14', '14:36', 120000],
            ['Old Bazaar', '07:22', '14:28', 100000],
            ['Temple Square', '07:30', '14:20', 90000],
          ],
        ],
        [
          'Route 3 – Nearby van',
          'MH12 QW 0917',
          [
            ['Green Park', '07:35', '14:15', 80000],
            ['Sai Colony', '07:42', '14:08', 70000],
          ],
        ],
      ];
      const fares: Array<{ stopId: string; farePaise: number }> = [];
      const saved: Array<{ id: string; stops: Array<{ id: string }> }> = [];
      for (const [name, number, stops] of routes) {
        const r = await api('office', 'POST', '/transport/routes', {
          name,
          vehicleId: vehicles[number],
        });
        const route = await api('office', 'PUT', `/transport/routes/${r.id}/stops`, {
          stops: stops.map(([n, pickupTime, dropTime]) => ({ name: n, pickupTime, dropTime })),
        });
        saved.push(route);
        route.stops.forEach((st: { id: string }, i: number) =>
          fares.push({ stopId: st.id, farePaise: stops[i]![3] }),
        );
      }
      await api('principal', 'PUT', '/transport/fares', { routes: [], stops: fares });

      // Transport (slice 2): riders from the first week of school; the van is full.
      const pupils = Object.values(roster).flat();
      const plan: Array<[number, number]> = [];
      for (let i = 0; i < 26; i++) plan.push([i % 2, i % saved[i % 2]!.stops.length]);
      for (let i = 0; i < 14; i++) plan.push([2, i % 2]);
      const riderIds: string[] = [];
      for (const [i, [ri, si]] of plan.entries()) {
        const student = pupils[i];
        if (!student) break;
        const r = await api('office', 'POST', '/transport/riders', {
          studentId: student,
          routeId: saved[ri]!.id,
          stopId: saved[ri]!.stops[si]!.id,
          startsOn: `${y}-06-${String(10 + (i % 5)).padStart(2, '0')}`,
        });
        riderIds.push(r.id);
      }
      // One moved stop and one who stopped riding.
      if (riderIds[2])
        await api('office', 'POST', `/transport/riders/${riderIds[2]}/change`, {
          on: `${y}-09-01`,
          routeId: saved[0]!.id,
          stopId: saved[0]!.stops[1]!.id,
        });
      if (riderIds[5])
        await api('office', 'POST', `/transport/riders/${riderIds[5]}/end`, {
          on: `${y}-10-31`,
          reason: 'Family moved nearer the school',
        });
    });

    await soft('visitors', async () => {
      // Visitors (slice 1): today's gate register, some still inside.
      const visits = [
        {
          name: 'Ramesh Kulkarni',
          phone: '9822033301',
          purpose: 'parent',
          toMeet: 'Mrs Kavya Iyer, Class 8 A',
          people: 2,
          idType: 'aadhaar',
          idLast4: '4821',
          out: true,
        },
        {
          name: 'BlueDart courier',
          phone: '9822033302',
          purpose: 'delivery',
          toMeet: 'Office',
          people: 1,
          out: true,
        },
        {
          name: 'Anil Deshmukh',
          phone: '9822033303',
          purpose: 'work',
          purposeNote: 'Projector repair, lab 2',
          toMeet: 'Office',
          people: 2,
          idType: 'staff_card',
          idLast4: 'TS09',
          out: false,
        },
        {
          name: 'Priya Nair',
          phone: '9822033304',
          purpose: 'admission',
          purposeNote: 'Class 1 next year',
          toMeet: 'Admissions desk',
          people: 3,
          idType: 'driving_licence',
          idLast4: '7730',
          out: false,
        },
        {
          name: 'S. Banerjee',
          phone: '9822033305',
          purpose: 'official',
          purposeNote: 'Fire safety inspection',
          toMeet: 'Principal',
          people: 1,
          idType: 'other',
          idLast4: 'FS21',
          out: false,
        },
      ];
      for (const { out, ...v } of visits) {
        const r = await api('office', 'POST', '/visitors', v);
        if (out) await api('office', 'POST', `/visitors/${r.id}/out`);
      }
    });

    await soft('pickup lists', async () => {
      // Visitors (slice 2): two more people who may collect Aarav; one removed earlier.
      await api('office', 'POST', '/visitors/pickup', {
        studentId: aarav,
        name: 'Vikram Sharma',
        relation: 'Uncle',
        phone: '9822044401',
        idType: 'driving_licence',
        idLast4: '5512',
        note: 'Collects on Saturdays',
      });
      const driver = await api('office', 'POST', '/visitors/pickup', {
        studentId: aarav,
        name: 'Mahesh Jadhav',
        relation: 'Family driver',
        phone: '9822044402',
      });
      await api('office', 'POST', '/visitors/pickup', {
        studentId: aarav,
        name: 'Ganesh Pawar',
        relation: 'Family driver',
        phone: '9822044403',
        idType: 'aadhaar',
        idLast4: '3307',
      });
      const old = driver.people.find((p: { name: string }) => p.name === 'Mahesh Jadhav');
      if (old)
        await api('office', 'POST', `/visitors/pickup/${old.id}/remove`, {
          reason: 'No longer works for the family',
        });
    });

    await soft('gate passes', async () => {
      // Visitors (slice 3): Aarav left early with his uncle; a pass waits for the office;
      // another is issued by the office and not yet handed over.
      const list = await api('office', 'GET', `/visitors/pickup/${aarav}`);
      const vikram = list.people.find((p: { name: string }) => p.name === 'Vikram Sharma');
      if (vikram) {
        const p = await api('gate', 'POST', '/visitors/passes', {
          studentId: aarav,
          collector: { kind: 'listed', personId: vikram.id },
          reason: 'Dentist appointment at 12:30',
        });
        await api('office', 'POST', `/visitors/passes/${p.id}/approve`, {});
        await api('gate', 'POST', `/visitors/passes/${p.id}/handover`);
      }
      const others = roster[s8A]!.slice(1, 3);
      if (others[0])
        await api('gate', 'POST', '/visitors/passes', {
          studentId: others[0],
          collector: {
            kind: 'other',
            name: 'Rakesh Behera',
            relation: 'Neighbour',
            phone: '9822055501',
            idType: 'aadhaar',
            idLast4: '6620',
          },
          reason: 'Mother unwell, asked the neighbour to fetch him',
        });
      if (others[1]) {
        const g = await api('office', 'GET', `/visitors/pickup/${others[1]}`);
        if (g.guardians[0])
          await api('office', 'POST', '/visitors/passes', {
            studentId: others[1],
            collector: { kind: 'guardian', guardianId: g.guardians[0].guardianId },
            reason: 'Fever since the morning',
          });
      }
    });

    await soft('health', async () => {
      // Health (slice 1): the nurse's records for three children of 8 A.
      const [a, b, c] = roster[s8A]!;
      await api('nurse', 'PUT', `/health/students/${a}`, {
        alert: 'Severe peanut allergy — EpiPen in the front pocket of his bag',
        emergency:
          'Give the EpiPen in the outer thigh, then call 108.\nTell the office to ring his mother.',
        allergies: 'Peanuts, cashews',
        conditions: 'Mild asthma (exercise)',
        medicines: 'Salbutamol inhaler before games',
        diet: 'No nuts; checks his tiffin with the teacher on trip days',
        doctorName: 'Dr. Sangeeta Pradhan',
        doctorPhone: '0674 254 1180',
        notes: 'Reaction at a birthday party in Class 6 needed hospital care.',
      });
      if (b)
        await api('nurse', 'PUT', `/health/students/${b}`, {
          alert: 'Type 1 diabetes — may need a snack in class',
          emergency:
            'If shaky or drowsy: give the glucose tablets in the pencil box, then call the nurse.',
          conditions: 'Type 1 diabetes',
          medicines: 'Insulin at home, morning and night',
        });
      if (c) await api('nurse', 'PUT', `/health/students/${c}`, { diet: 'Vegetarian' });
      // Health (slice 2): Aarav's parent tells the nurse about a new allergy.
      await api('parent', 'POST', `/health/children/${a}/suggestions`, {
        alert: 'Severe peanut allergy — EpiPen in the front pocket of his bag',
        emergency:
          'Give the EpiPen in the outer thigh, then call 108.\nTell the office to ring his mother.',
        allergies: 'Peanuts, cashews, sesame',
        conditions: 'Mild asthma (exercise)',
        medicines: 'Salbutamol inhaler before games',
        diet: 'No nuts or sesame; checks his tiffin with the teacher on trip days',
        doctorName: 'Dr. Sangeeta Pradhan',
        doctorPhone: '0674 254 1180',
        note: 'Allergy test at the clinic last week found sesame too.',
      });
      // Health (slice 5): Aarav's vaccinations and this year's check-up.
      for (const v of [
        { givenOn: '2013-09-20', vaccine: 'mmr', dose: '2' },
        {
          givenOn: '2016-11-04',
          vaccine: 'td',
          dose: 'booster',
          note: 'From the immunisation card',
        },
        { givenOn: `${String(new Date().getFullYear() - 1)}-10-12`, vaccine: 'typhoid' },
      ])
        await api('nurse', 'POST', `/health/students/${a}/vaccinations`, v);
      await api('nurse', 'POST', `/health/students/${a}/checkups`, {
        checkedOn: todayIst(),
        heightCm: 148.5,
        weightKg: 39,
        visionLeft: '6/6',
        visionRight: '6/9',
        teeth: 'One cavity, lower left',
        hearing: 'Normal',
        note: 'Asked parents to see an eye doctor for the right eye.',
      });
      // Health (slice 3): today's sick room.
      const visits = [
        {
          studentId: b,
          complaint: 'Felt shaky before lunch',
          treatment: 'Glucose tablets and a biscuit; sugar normal after 15 minutes',
          outcome: 'rested',
          tellParents: true,
        },
        {
          studentId: roster[s8A]![4],
          complaint: 'Scraped knee at games',
          treatment: 'Cleaned and dressed',
          outcome: 'class',
        },
        {
          studentId: a,
          complaint: 'Fever 101°F and headache',
          treatment: 'Paracetamol syrup as the parents allowed; rested in the sick room',
          outcome: 'home',
        },
      ];
      for (const v of visits) if (v.studentId) await api('nurse', 'POST', '/health/visits', v);
    });

    let bookId = '';
    await soft('library-books', async () => {
      // Library books (slice 1): a small catalogue; old stock keeps its register numbers.
      const books: Array<[Record<string, unknown>, Record<string, unknown>]> = [
        [
          {
            title: 'Wings of Fire',
            authors: 'A. P. J. Abdul Kalam',
            publisher: 'Universities Press',
            year: 1999,
            isbn: '817371505X',
            language: 'English',
            subject: 'Biography',
            callNumber: '920 KAL',
          },
          {
            count: 3,
            firstAccessionNo: 1041,
            shelf: 'B-1',
            pricePaise: 25_000,
            acquiredOn: '2019-07-10',
            source: 'donation',
            sourceName: 'Class of 2019',
          },
        ],
        [
          {
            title: 'Godan',
            authors: 'Premchand',
            publisher: 'Rajkamal Prakashan',
            year: 1936,
            isbn: '9789352904402',
            language: 'Hindi',
            subject: 'Hindi novels',
            callNumber: '891.43 PRE',
          },
          {
            count: 4,
            shelf: 'H-2',
            pricePaise: 29_500,
            acquiredOn: '2026-06-12',
            source: 'purchase',
            sourceName: 'Bharati Book Store',
            billNo: '4471',
          },
        ],
        [
          {
            title: 'The Story of My Experiments with Truth',
            authors: 'M. K. Gandhi',
            publisher: 'Navajivan',
            language: 'English',
            subject: 'Biography',
            callNumber: '920 GAN',
          },
          {
            count: 2,
            shelf: 'B-1',
            pricePaise: 6_000,
            acquiredOn: '2026-06-12',
            source: 'purchase',
            sourceName: 'Bharati Book Store',
            billNo: '4471',
          },
        ],
        [
          {
            title: 'Panchatantra Stories',
            authors: 'Vishnu Sharma (retold)',
            publisher: 'National Book Trust',
            language: 'Hindi',
            subject: 'Stories',
            callNumber: '398.2 PAN',
          },
          {
            count: 5,
            shelf: 'K-4',
            pricePaise: 9_000,
            acquiredOn: '2026-07-01',
            source: 'purchase',
            sourceName: 'NBT book fair',
          },
        ],
        [
          {
            title: 'NCERT Science Exemplar, Class 8',
            publisher: 'NCERT',
            year: 2024,
            language: 'English',
            subject: 'Science',
            callNumber: '507 NCE',
          },
          {
            count: 6,
            shelf: 'R-1',
            pricePaise: 12_000,
            acquiredOn: '2026-04-05',
            source: 'purchase',
            sourceName: 'NCERT sales counter',
          },
        ],
      ];
      for (const [book, copies] of books) {
        const b = await api('librarian', 'POST', '/library-books/titles', { ...book, copies });
        if (book.title === 'Godan') bookId = b.id;
      }
      // One worn-out copy taken out of stock.
      const g = await api('librarian', 'GET', `/library-books/titles/${bookId}`);
      await api('librarian', 'POST', `/library-books/copies/${g.copyList[0].id}/withdraw`, {
        reason: 'Pages torn out',
      });
      // Library books (slice 2): books out, one of them overdue.
      const lend = (borrower: object, accessionNo: number) =>
        api('librarian', 'POST', '/library-books/loans', { borrower, accessionNo });
      await lend({ kind: 'student', id: aarav }, 1045);
      const [, b2, b3] = roster[s8A]!;
      if (b2) await lend({ kind: 'student', id: b2 }, 1041);
      await lend({ kind: 'staff', id: staffIds.Kavya! }, 1060);
      if (b3) {
        const late = await lend({ kind: 'student', id: b3 }, 1051);
        // Issued three weeks ago: now five days overdue.
        await tenant.run(school.id, () =>
          db.libraryLoan.update({
            where: { id: late.id },
            data: {
              issuedOn: new Date(Date.now() - 19 * 86_400_000),
              dueOn: new Date(Date.now() - 5 * 86_400_000),
            },
          }),
        );
      }
    });

    // Hostel (slices 1–4): two blocks, rooms with beds, boarders, tonight's roll-call, outings.
    await soft('hostel', async () => {
      for (const name of ['Three-bed', 'Dormitory'])
        await api('warden', 'POST', '/hostel/room-types', { name });
      let setup = await api('warden', 'GET', '/hostel/setup');
      const type = (n: string) => setup.roomTypes.find((t: { name: string }) => t.name === n).id;
      await api('accountant', 'PUT', `/hostel/room-types/${type('Three-bed')}/fee`, {
        monthlyFeePaise: 350_000,
      });
      await api('accountant', 'PUT', `/hostel/room-types/${type('Dormitory')}/fee`, {
        monthlyFeePaise: 250_000,
      });
      await api('warden', 'POST', '/hostel/blocks', { name: 'Ganga', kind: 'girls' });
      await api('warden', 'POST', '/hostel/blocks', { name: 'Mahanadi', kind: 'boys' });
      setup = await api('warden', 'GET', '/hostel/setup');
      const block = (n: string) => setup.blocks.find((b: { name: string }) => b.name === n).id;
      for (const [b, room, t, beds] of [
        ['Mahanadi', '101', 'Three-bed', 3],
        ['Mahanadi', '102', 'Three-bed', 3],
        ['Mahanadi', '103', 'Dormitory', 6],
        ['Ganga', '201', 'Three-bed', 3],
        ['Ganga', '202', 'Dormitory', 6],
      ] as const)
        await api('warden', 'POST', '/hostel/rooms', {
          blockId: block(b),
          name: room,
          roomTypeId: type(t),
          beds,
          floor: room.startsWith('1') ? 'Ground' : 'First',
        });
      setup = await api('warden', 'GET', '/hostel/setup');
      const bedsOf = (b: string) =>
        setup.blocks
          .find((x: { name: string }) => x.name === b)
          .rooms.flatMap((r: { beds: Array<{ id: string }> }) => r.beds.map((x) => x.id));
      const boys = bedsOf('Mahanadi');
      const girls = bedsOf('Ganga');
      const kids = [...roster[s6A]!.slice(5, 9), ...roster[s6B]!.slice(5, 9)];
      const allot: string[] = [];
      for (const [i, id] of kids.entries()) {
        const st = await tenant.run(school.id, () =>
          db.student.findUniqueOrThrow({ where: { id }, select: { gender: true } }),
        );
        const pool = st.gender === 'female' ? girls : boys;
        const bedId = pool.shift();
        if (!bedId) continue;
        const from = `${y}-06-${String(10 + i).padStart(2, '0')}`;
        await api('warden', 'POST', '/hostel/stays', {
          studentId: id,
          bedId,
          startsOn: from < today ? from : today,
        });
        allot.push(id);
      }
      // Last night's roll-call of the boys' block: one missing.
      const rc = await api('warden', 'GET', `/hostel/roll-call?blockId=${block('Mahanadi')}`);
      if (rc.boarders.length)
        await api('warden', 'PUT', '/hostel/roll-call', {
          blockId: block('Mahanadi'),
          date: today,
          marks: rc.boarders.map((b: { studentId: string }, i: number) => ({
            studentId: b.studentId,
            mark: i === 1 ? 'absent' : 'present',
            note: i === 1 ? 'Not in room at 9 pm' : null,
          })),
        });
      // Outings: one a parent asked for, one approved, one out now.
      const at = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
      const ask = (studentId: string, kind: string, from: number, to: number, reason: string) =>
        api('warden', 'POST', '/hostel/outings', {
          studentId,
          kind,
          leavesAt: at(from),
          returnsBy: at(to),
          reason,
        });
      if (allot[0]) await ask(allot[0], 'home', 20, 68, 'Sister’s wedding at home');
      if (allot[2]) {
        const o = await ask(allot[2], 'outing', 0.05, 4, 'Dentist visit');
        const g = await api('warden', 'GET', '/hostel/outings?view=today');
        const row = g.data.find((x: { id: string }) => x.id === o.id);
        if (row?.pickup?.[0])
          await api('warden', 'POST', `/hostel/outings/${o.id}/out`, { handedTo: row.pickup[0] });
      }
      if (allot[5]) {
        const o = await ask(allot[5], 'outing', 26, 30, 'Science fair at the district school');
        await tenant.run(school.id, () =>
          db.hostelOuting.update({
            where: { id: o.id },
            data: { status: 'requested', askedVia: 'parent', decidedBy: null, decidedAt: null },
          }),
        );
      }
    });

    // Inventory (slices 1–3): store items with purchases and issues, a count short of the
    // books waiting for the principal, and the asset register with one disposal to decide.
    await soft('inventory', async () => {
      const ago = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
      const items: Array<[string, string, string, number, number, number, string]> = [
        // name, unit, category, reorder level, bought, price (₹), supplier
        ['Chalk (white)', 'box', 'Stationery', 10, 40, 45, 'Utkal Stationers'],
        ['Whiteboard marker', 'piece', 'Stationery', 20, 60, 35, 'Utkal Stationers'],
        ['A4 paper', 'ream', 'Stationery', 15, 30, 290, 'Utkal Stationers'],
        ['Floor cleaner', 'litre', 'Housekeeping', 10, 25, 120, 'Kalinga Traders'],
        ['Hand wash', 'litre', 'Housekeeping', 8, 12, 150, 'Kalinga Traders'],
        ['Test tubes', 'piece', 'Science lab', 30, 100, 18, 'Odisha Scientific'],
      ];
      for (const [name, unit, category, reorderLevel] of items)
        await api('store', 'POST', '/inventory/items', { name, unit, category, reorderLevel });
      const list = (await api('store', 'GET', '/inventory/items')).data as Array<{
        id: string;
        name: string;
      }>;
      const item = (n: string) => list.find((i) => i.name === n)!.id;
      for (const [name, , , , qty, rupees, supplier] of items)
        await api('store', 'POST', '/inventory/stock-in', {
          itemId: item(name),
          qty,
          unitPricePaise: rupees * 100,
          supplier,
          billNo: `B-${String(4100 + qty)}`,
          onDate: ago(20),
        });
      const issue = (
        name: string,
        qty: number,
        to: { toStaffId?: string; toPlace?: string },
        d: number,
      ) =>
        api('store', 'POST', '/inventory/issue', {
          itemId: item(name),
          qty,
          ...to,
          onDate: ago(d),
        });
      await issue('Chalk (white)', 12, { toStaffId: staffIds.Kavya! }, 12);
      await issue('Chalk (white)', 10, { toStaffId: staffIds.Meena! }, 6);
      await issue('Whiteboard marker', 44, { toPlace: 'Staff room' }, 9);
      await issue('A4 paper', 18, { toPlace: 'Office' }, 4);
      await issue('Floor cleaner', 9, { toPlace: 'Housekeeping' }, 3);
      await issue('Hand wash', 6, { toPlace: 'Junior block washrooms' }, 2);
      await issue('Test tubes', 20, { toStaffId: staffIds.Ravi! }, 5);
      // Stock-take: five test tubes broken in the lab, waiting for the principal.
      await api('store', 'POST', '/inventory/count', {
        itemId: item('Test tubes'),
        counted: 75,
        reason: 'Five broken during the Class 9 practical',
      });

      const assets: Array<Record<string, unknown>> = [
        {
          name: 'Desktop computer',
          category: 'Computers',
          location: 'Computer lab',
          custodianStaffId: staffIds.Amit,
          condition: 'good',
          purchasedOn: ago(400),
          pricePaise: 4_250_000,
          supplier: 'Infotech Bhubaneswar',
          billNo: 'IT/2291',
        },
        {
          name: 'Desktop computer',
          category: 'Computers',
          location: 'Computer lab',
          custodianStaffId: staffIds.Amit,
          condition: 'good',
          purchasedOn: ago(400),
          pricePaise: 4_250_000,
          supplier: 'Infotech Bhubaneswar',
          billNo: 'IT/2291',
        },
        {
          name: 'Projector',
          category: 'AV',
          location: 'Room 8A',
          custodianStaffId: staffIds.Kavya,
          condition: 'new',
          purchasedOn: ago(60),
          pricePaise: 3_800_000,
          supplier: 'Infotech Bhubaneswar',
          billNo: 'IT/2417',
        },
        {
          name: 'Steel almirah',
          category: 'Furniture',
          location: 'Office',
          condition: 'fair',
          purchasedOn: ago(1500),
          pricePaise: 1_450_000,
        },
        {
          name: 'Microscope',
          category: 'Science lab',
          location: 'Science lab',
          custodianStaffId: staffIds.Ravi,
          condition: 'good',
          purchasedOn: ago(900),
          pricePaise: 1_200_000,
          supplier: 'Odisha Scientific',
        },
        {
          name: 'Printer',
          category: 'Computers',
          location: 'Office',
          condition: 'broken',
          purchasedOn: ago(2200),
          pricePaise: 1_800_000,
          notes: 'Paper feed broken; not worth repairing',
        },
      ];
      const made: Array<{ id: string }> = [];
      for (const a of assets) made.push(await api('store', 'POST', '/inventory/assets', a));
      await api('store', 'POST', `/inventory/assets/${made[5]!.id}/dispose`, {
        reason: 'Beyond repair; the service centre quoted more than a new one',
      });
    });

    // Payroll (slice 1): pay heads, salary templates per post, salaries from last month, one
    // raise from next month, and one staff member still without a salary.
    await soft('payroll', async () => {
      const month = (n: number) => {
        const d = new Date(`${todayIst().slice(0, 7)}-01T00:00:00Z`);
        d.setUTCMonth(d.getUTCMonth() + n);
        return d.toISOString().slice(0, 7);
      };
      let setup = await api('accountant', 'GET', '/payroll/setup');
      for (const [name, kind, calc] of [
        ['DA', 'earning', 'percent'],
        ['HRA', 'earning', 'percent'],
        ['Transport allowance', 'earning', 'fixed'],
        ['Staff welfare fund', 'deduction', 'fixed'],
      ])
        await api('accountant', 'POST', '/payroll/heads', { name, kind, calc });
      setup = await api('accountant', 'GET', '/payroll/setup');
      const h = (n: string) => setup.heads.find((x: { name: string }) => x.name === n).id;
      const template = (basic: number, transport: number) => [
        { headId: h('Basic'), amountPaise: basic * 100 },
        { headId: h('DA'), percentBp: 5300 },
        { headId: h('HRA'), percentBp: 1000 },
        { headId: h('Transport allowance'), amountPaise: transport * 100 },
        { headId: h('Staff welfare fund'), amountPaise: 20_000 },
      ];
      const tpl: Record<string, string> = {};
      for (const [name, basic, transport] of [
        ['PGT', 47_600, 3_600],
        ['TGT', 44_900, 3_600],
        ['PRT', 35_400, 1_800],
        ['Office staff', 25_500, 1_800],
      ] as const)
        tpl[name] = (
          await api('accountant', 'POST', '/payroll/templates', {
            name,
            lines: template(basic, transport),
          })
        ).id;
      const pay = (staffId: string | undefined, t: string) =>
        staffId
          ? api('accountant', 'POST', '/payroll/salaries', {
              staffId,
              fromMonth: month(-1),
              templateId: tpl[t],
              lines: [],
            })
          : null;
      await pay(staffIds.Ananya, 'PGT');
      await pay(staffIds.Amit, 'PGT');
      for (const k of ['Kavya', 'Meena', 'Ravi', 'Sunil', 'Rekha']) await pay(staffIds[k], 'TGT');
      await pay(staffIds.Priya, 'PRT');
      await pay(staffIds.Suresh, 'Office staff');
      // Meera and Bikash have no salary yet; Kavya gets a raise next month.
      if (staffIds.Kavya)
        await api('accountant', 'POST', '/payroll/salaries', {
          staffId: staffIds.Kavya,
          fromMonth: month(1),
          templateId: tpl.TGT,
          note: 'Annual increment',
          lines: template(46_300, 3_600),
        });
      // PF on Basic + DA capped at ₹15,000; ESI (nobody here earns under its limit);
      // example PT slabs a school would type from its state's rules.
      await api('accountant', 'PUT', '/payroll/statutory', {
        pf: {
          on: true,
          employeeBp: 1200,
          employerBp: 1200,
          ceilingPaise: 1_500_000,
          headIds: [h('Basic'), h('DA')],
        },
        esi: { on: true, employeeBp: 75, employerBp: 325, ceilingPaise: 2_100_000 },
        pt: {
          on: true,
          slabs: [
            { fromPaise: 1_333_400, amountPaise: 12_500 },
            { fromPaise: 2_500_100, amountPaise: 20_000 },
          ],
        },
      });
      // Last month approved (payslips out); this month prepared with one TDS, waiting for the
      // principal.
      const last = await api('accountant', 'POST', '/payroll/runs', { month: month(-1) });
      await api('principal', 'POST', `/payroll/runs/${last.run.id}/approve`);
      // Bank details for most staff; last month paid by bank file, Priya by cheque.
      const accounts: Array<[string, string, string]> = [
        ['Ananya', '30219876541', 'SBIN0001234'],
        ['Amit', '30219876552', 'SBIN0001234'],
        ['Kavya', '50100234567812', 'HDFC0000456'],
        ['Meena', '50100234567823', 'HDFC0000456'],
        ['Ravi', '30219876563', 'SBIN0001234'],
        ['Sunil', '30219876574', 'SBIN0001234'],
        ['Rekha', '30219876585', 'SBIN0001234'],
        ['Suresh', '30219876596', 'SBIN0001234'],
      ];
      for (const [k, accountNo, ifsc] of accounts)
        if (staffIds[k])
          await api('accountant', 'PUT', `/payroll/bank-accounts/${staffIds[k]}`, {
            holderName: k,
            accountNo,
            ifsc,
            bankName: ifsc.startsWith('SBIN') ? 'SBI, Saheed Nagar' : 'HDFC Bank, Patia',
          });
      const lastLines = (await api('accountant', 'GET', `/payroll/runs/month/${month(-1)}`))
        .lines as Array<{ id: string; staff: { id: string } }>;
      await api('accountant', 'POST', `/payroll/runs/${last.run.id}/pay`, {
        paidOn: todayIst().slice(0, 8) + '01',
        lines: lastLines.map((l, i) =>
          l.staff.id === staffIds.Priya
            ? { lineId: l.id, mode: 'cheque', ref: '204518' }
            : { lineId: l.id, mode: 'bank', ref: `SBINR5202612${String(i).padStart(4, '0')}` },
        ),
      });
      const now = await api('accountant', 'POST', '/payroll/runs', { month: month(0) });
      const ananya = now.lines.find(
        (l: { staff: { id: string } }) => l.staff.id === staffIds.Ananya,
      );
      if (ananya)
        await api('accountant', 'PUT', `/payroll/runs/lines/${ananya.id}`, {
          tdsPaise: 350_000,
          ptPaise: null,
        });
    });

    // Reports: the principal saved this financial year's income vs expense.
    await soft('reports', async () => {
      const m = todayIst().slice(0, 7);
      const fy = Number(m.slice(0, 4)) - (Number(m.slice(5, 7)) < 4 ? 1 : 0);
      await api('principal', 'POST', '/reports/saved', {
        name: `FY ${fy}-${String((fy + 1) % 100).padStart(2, '0')}`,
        kind: 'income-expense',
        filters: { from: `${fy}-04`, to: `${fy + 1}-03` },
      });
    });

    // Service book: a promotion, a training and an award for Kavya; a qualification for Meena.
    await soft('service-book', async () => {
      const staff = (await api('office', 'GET', '/service-book/staff')).data as {
        id: string;
        name: string;
      }[];
      const id = (n: string) => staff.find((x) => x.name.startsWith(n))!.id;
      const write = (who: 'office' | 'principal', name: string, body: object) =>
        api(who, 'POST', `/service-book/staff/${id(name)}/entries`, body);
      await write('office', 'Kavya', {
        kind: 'qualification',
        onDate: '2022-05-30',
        title: 'B.Ed., Utkal University',
      });
      await write('office', 'Kavya', {
        kind: 'post',
        onDate: '2023-04-01',
        title: 'Made TGT English (was PRT)',
        orderRef: 'GV/ADM/2023/18',
      });
      await write('office', 'Kavya', {
        kind: 'training',
        onDate: '2024-05-21',
        title: 'CBSE capacity building: competency-based assessment',
        details: 'Two days, CoE Bhubaneswar',
      });
      await write('principal', 'Kavya', {
        kind: 'award',
        onDate: '2025-09-05',
        title: 'Best Teacher award, Teachers’ Day',
      });
      await write('office', 'Meena', {
        kind: 'qualification',
        onDate: '2024-03-15',
        title: 'M.Sc. Mathematics (distance), IGNOU',
      });
    });

    // Staff attendance: the office has marked the last school days (one late, one absent).
    await soft('staff-attendance', async () => {
      let marked = 0;
      for (let n = 0; marked < 6 && n < 20; n++) {
        const d = new Date(`${todayIst()}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() - n);
        const date = d.toISOString().slice(0, 10);
        const day = await api('office', 'GET', `/staff-attendance/day?date=${date}`);
        if (day.closed) continue;
        const marks = (
          day.rows as { staff: { id: string }; leave: { halfDay: string | null } | null }[]
        )
          .filter((r) => !r.leave || r.leave.halfDay)
          .map((r, i) => ({
            staffId: r.staff.id,
            mark: r.leave
              ? 'half_day'
              : marked === 1 && i === 2
                ? 'absent'
                : i === 4
                  ? 'late'
                  : 'present',
            note: i === 4 ? 'Bus late' : null,
          }));
        // Today: leave the last two for the office to finish.
        await api('office', 'PUT', '/staff-attendance/day', {
          date,
          marks: n === 0 ? marks.slice(0, -2) : marks,
        });
        marked++;
      }
    });

    // Expenses: starter categories, a month of spending with bills, one waiting for the principal.
    await soft('expenses', async () => {
      const setup = await api('accountant', 'POST', '/expenses/categories/starters');
      const cat = (n: string) =>
        setup.categories.find((c: { name: string }) => c.name.startsWith(n)).id as string;
      const day = (n: number) => {
        const d = new Date(`${todayIst()}T00:00:00Z`);
        d.setUTCDate(Math.max(1, d.getUTCDate() - n));
        return d.toISOString().slice(0, 10);
      };
      const PNG =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      for (const [n, c, payee, rupees, mode, ref, what] of [
        [12, 'Electricity', 'TPCODL', 18_640, 'bank', 'UTR6612094', 'November bill'],
        [10, 'Stationery', 'Kalinga Stationers', 2_350, 'upi', 'UPI4471203', 'Chalk, registers'],
        [8, 'Repairs', 'Sahoo Electricals', 4_200, 'cash', null, 'Two ceiling fans in 6-A'],
        [6, 'Cleaning', 'Clean Odisha Services', 3_800, 'upi', 'UPI4472910', 'Phenyl, brooms'],
        [3, 'Telephone', 'BSNL', 1_180, 'bank', 'UTR6618822', 'Office broadband'],
        [1, 'Events', 'Utkal Decorators', 12_500, 'cheque', '004517', 'Annual day stage'],
      ] as const)
        await api('accountant', 'POST', '/expenses', {
          spentOn: day(n),
          categoryId: cat(c),
          payee,
          amountPaise: rupees * 100,
          mode,
          ref,
          description: what,
          bill: { fileName: 'bill.png', file: PNG },
        });
    });

    // Privacy: the notice, so the register and the parent card have something to show.
    await soft('privacy', async () => {
      await api('principal', 'POST', '/privacy/notice', {
        body: 'We keep your child’s details to teach them, keep them safe and reach you about school. Only staff who need them can see them. We never sell them or use them for advertising.',
        purposes: [
          {
            key: randomUUID(),
            title: 'Photos on the school website',
            detail: 'Photos of school events in which your child can be seen.',
          },
          {
            key: randomUUID(),
            title: 'Photos in the school magazine',
            detail: 'Printed photos of class work, sports and annual day.',
          },
        ],
      });
    });

    // Let after-commit work (notifications) finish.
    while ((await ctx.events.dispatchOnce()) > 0);

    return {
      yearId,
      ids: {
        book: bookId,
        s8A,
        s6A,
        s6B,
        aarav,
        kavya: staffIds.Kavya!,
        receiptId,
        hyId,
        resultId,
        certId,
        tcId,
        feeCertId,
      },
      dueStudent: names.get(dueStudent) ?? 'Aarav',
    };
  } finally {
    await app.close();
    await db.$disconnect();
  }
}
