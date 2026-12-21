/**
 * pnpm manual:shots [name ...]
 *
 * Takes the user manual's screenshots from the real app, with a made-up school
 * (demo-school.ts):
 *   1. a fresh `manual_demo` schema in the TEST database (never the dev database), migrated;
 *   2. the demo school seeded through the API;
 *   3. the API and the web app started on spare ports (4317 / 5317) against it;
 *   4. headless Chrome (DevTools protocol over Node's WebSocket, no extra dependency) signs in as
 *      each role and saves docs/user-manual/images/<name>.png, light theme, reduced motion.
 * Then `pnpm manual:build`. Pass shot names to retake only those (the school is seeded again).
 *
 * Adding a screen to the manual: add its line to SHOTS and its ![caption](images/<name>.png) to
 * the chapter.
 */
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO_PASSWORD, DEMO_USERS, seedDemoSchool } from './demo-school.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const images = join(root, 'docs/user-manual/images');
const API_PORT = 4317;
const WEB_PORT = 5317;
const CDP_PORT = 9333;
const WEB = `http://localhost:${WEB_PORT}`;
/** --reuse: use the demo school and servers of an earlier run (still up) instead of rebuilding them. */
const reuse = process.argv.includes('--reuse');
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const SAVED = join(tmpdir(), 'usms-manual-demo.json');

type Who = keyof typeof DEMO_USERS | null;
interface Ctx {
  ids: Awaited<ReturnType<typeof seedDemoSchool>>['ids'];
  dueStudent: string;
  today: string;
}
/** The Monday a week before the demo's leave week (Ravi's sick day, demo-school.ts). */
const lastWeekMonday = (today: string) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 3);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCDate(d.getUTCDate() - 7);
  return d.toISOString().slice(0, 10);
};
interface Shot {
  name: string;
  who: Who;
  path: (c: Ctx) => string;
  phone?: boolean;
  /** Runs in the page after it has loaded (helpers: pick, type, click, scrollTo). */
  act?: (c: Ctx) => string;
  height?: number;
  /**
   * Rewrites one API answer for this shot only, e.g. to show the setup guide as a brand-new
   * school sees it while the demo school is fully set up. The page itself is the real app.
   */
  respond?: { path: string; edit: (body: any) => unknown }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const SHOTS: Shot[] = [
  { name: 'login', who: null, path: () => '/login' },
  { name: 'home', who: 'principal', path: () => '/' },
  {
    name: 'search',
    who: 'office',
    path: () => '/',
    act: () => `await key('k', true); await type('input', 'Aarav'); await wait(900);`,
  },
  {
    name: 'setup-guide',
    who: 'admin',
    path: () => '/',
    respond: {
      path: '/api/v1/setup',
      // A school two steps in: profile and year done, the rest to do.
      edit: (g: { steps: Array<{ key: string; done: boolean; marked: boolean }> }) => {
        const steps = g.steps.map((x, i) => ({ ...x, done: i < 2, marked: false }));
        return { ...g, steps, done: 2, hidden: false };
      },
    },
  },
  {
    name: 'themes',
    who: 'meena',
    // The theme choice is on the profile, opened from the foot of the sidebar (#77).
    path: () => '/profile',
  },
  { name: 'settings', who: 'admin', path: () => '/settings' },
  {
    name: 'school-logo',
    who: 'admin',
    path: () => '/settings',
    act: () => `document.querySelector('#profile-h').scrollIntoView(); await wait(400);`,
  },
  { name: 'calendar', who: 'office', path: () => '/calendar' },
  { name: 'modules', who: 'admin', path: () => '/modules' },
  {
    name: 'app-poster',
    who: 'office',
    path: () => '/settings/app-poster',
    height: 1500,
    // As it looks once the app is on Google Play.
    respond: {
      path: '/api/v1/app-version',
      edit: (b) => ({
        ...b,
        storeUrl: 'https://play.google.com/store/apps/details?id=com.eakpustak.gurukul',
      }),
    },
  },
  { name: 'classes', who: 'admin', path: () => '/classes' },
  { name: 'subjects', who: 'admin', path: () => '/subjects' },
  { name: 'students-list', who: 'office', path: () => '/students' },
  { name: 'student-admit', who: 'office', path: () => '/students/new' },
  { name: 'student-profile', who: 'office', path: (c) => `/students/${c.ids.aarav}`, height: 1100 },
  {
    name: 'id-cards',
    who: 'office',
    path: () => '/students/id-cards',
    act: () => `await pick(0, 'Class 8'); await wait(400); await pick(1, 'A'); await wait(1500);`,
  },
  { name: 'import', who: 'office', path: () => '/students/import' },
  { name: 'staff-list', who: 'office', path: () => '/staff' },
  { name: 'staff-profile', who: 'admin', path: (c) => `/staff/${c.ids.kavya}`, height: 1050 },
  { name: 'attendance-day', who: 'office', path: (c) => `/attendance?date=${c.today}` },
  {
    name: 'attendance-sheet',
    who: 'kavya',
    phone: true,
    path: (c) => `/attendance?date=${c.today}&section=${c.ids.s8A}`,
  },
  {
    name: 'attendance-register',
    who: 'office',
    path: (c) => `/attendance?tab=register&section=${c.ids.s8A}`,
  },
  { name: 'attendance-summary', who: 'principal', path: () => '/attendance?tab=summary' },
  { name: 'notices', who: 'kavya', path: () => '/notices' },
  {
    name: 'notice-new',
    who: 'office',
    path: () => '/notices',
    act: () => `await click('New notice'); await wait(700);`,
  },
  { name: 'messages', who: 'office', path: () => '/notices?tab=messages', height: 1000 },
  {
    name: 'message-new',
    who: 'office',
    path: () => '/notices?tab=messages',
    height: 1500,
    act: () =>
      `await click('New message'); await wait(500);` +
      `await pick(0, 'School closed'); await wait(300);` +
      `await type('input[aria-label="Slot 1 text"]', 'Monday');` +
      `await type('input[aria-label="Slot 2 text"]', 'Guru Nanak Jayanti'); await wait(200);` +
      `await pick(3, 'School name'); await wait(200);` +
      `await click('Check who gets it'); await wait(900);`,
  },
  { name: 'events', who: 'office', path: () => '/events' },
  { name: 'admissions', who: 'office', path: () => '/admissions', height: 900 },
  { name: 'admissions-apply', who: null, path: () => '/apply', phone: true },
  { name: 'certificates', who: 'principal', path: () => '/certificates' },
  {
    name: 'certificate-print',
    who: 'office',
    path: (c) => `/certificates/${c.ids.certId}/print`,
    height: 1200,
  },
  {
    name: 'certificate-tc',
    who: 'office',
    path: (c) => `/certificates/${c.ids.tcId}/print`,
    height: 1500,
  },
  { name: 'rte', who: 'office', path: () => '/rte' },
  {
    name: 'rte-claims',
    who: 'office',
    path: () => '/rte/claims',
    act: () => `await click('C-1 · First installment'); await wait(900);`,
  },
  { name: 'rte-scholarships', who: 'office', path: () => '/rte/scholarships' },
  { name: 'transport', who: 'office', path: () => '/transport', height: 1250 },
  { name: 'transport-riders', who: 'office', path: () => '/transport/riders', height: 1100 },
  {
    name: 'certificate-fee',
    who: 'office',
    path: (c) => `/certificates/${c.ids.feeCertId}/print`,
    height: 1200,
  },
  { name: 'homework', who: 'meena', path: (c) => `/homework?section=${c.ids.s8A}` },
  {
    name: 'homework-set',
    who: 'meena',
    path: (c) => `/homework?section=${c.ids.s8A}`,
    act: () => `await click('Set homework'); await wait(700);`,
  },
  {
    name: 'homework-hand-ins',
    who: 'meena',
    path: (c) => `/homework?section=${c.ids.s8A}`,
    act: () => `await click('handed in, see hand-ins'); await wait(700);`,
  },
  {
    name: 'homework-library',
    who: 'meena',
    path: (c) => `/homework?section=${c.ids.s8A}`,
    height: 1200,
    act: () =>
      `await clickFirst('[aria-label="Change Exercise 4.2, questions 1–10"]'); await wait(700); await click('Link study material'); await wait(900);`,
  },
  {
    name: 'parent-hand-in',
    who: 'parent',
    phone: true,
    path: () => '/family',
    act: () => `await click('Read chapter 3 and write a summary'); await wait(700);`,
  },
  { name: 'diary', who: 'kavya', path: (c) => `/diary?section=${c.ids.s8A}`, height: 1100 },
  {
    name: 'diary-seen',
    who: 'kavya',
    path: (c) => `/diary?section=${c.ids.s8A}`,
    act: () => `await click('Seen by'); await wait(800);`,
  },
  {
    name: 'diary-history',
    who: 'meena',
    path: (c) =>
      `/diary?section=${c.ids.s8A}&date=${new Date(Date.parse(`${c.today}T00:00:00Z`) - 864e5).toISOString().slice(0, 10)}`,
    act: () => `await clickFirst('[aria-label="Earlier wording"]'); await wait(500);`,
  },
  { name: 'library', who: 'office', path: () => '/library' },
  {
    name: 'leave-ask',
    who: 'meena',
    path: () => '/leave',
    act: () => `await click('Ask for leave'); await wait(700);`,
  },
  { name: 'leave-requests', who: 'principal', path: () => '/leave?tab=requests' },
  {
    name: 'substitutes',
    who: 'office',
    path: (c) => `/timetable/substitutes?date=${lastWeekMonday(c.today)}`,
  },
  {
    name: 'substitutes-pick',
    who: 'office',
    path: (c) => `/timetable/substitutes?date=${lastWeekMonday(c.today)}`,
    act: () => `await wait(600); await click('Change'); await wait(1200);`,
  },
  {
    name: 'substitutes-report',
    who: 'office',
    path: (c) => `/timetable/substitutes?tab=month&date=${lastWeekMonday(c.today)}`,
  },
  {
    name: 'leave-away',
    who: 'principal',
    path: () => '/leave?tab=away',
    act: () =>
      `await wait(500); if (![...document.querySelectorAll('button')].some(b => b.textContent.includes('Meena Iyer'))) { document.querySelector('[aria-label="Next month"]').click(); await wait(800); } await click('Meena Iyer'); await wait(900);`,
  },
  {
    name: 'library-add',
    who: 'meena',
    path: () => '/library',
    act: () => `await click('Add material'); await wait(700);`,
  },
  { name: 'timetable-bells', who: 'office', path: () => '/timetable', height: 1000 },
  {
    name: 'timetable-grid',
    who: 'office',
    path: (c) => `/timetable/grid?section=${c.ids.s8A}`,
    height: 1700,
  },
  { name: 'timetable-teacher', who: 'meena', path: () => '/timetable/teachers' },
  {
    name: 'timetable-versions',
    who: 'office',
    path: () => '/timetable',
    act: () => `await click('New version'); await wait(700);`,
  },
  { name: 'parent-home', who: 'parent', phone: true, path: () => '/family' },
  {
    name: 'parent-home-hindi',
    who: 'parent',
    phone: true,
    path: () => '/family',
    respond: {
      path: '/api/v1/system/bootstrap',
      edit: (b) => ({
        ...b,
        user: { ...b.user, locale: 'hi' },
        settings: { ...b.settings, parentLanguages: ['hi', 'or'] },
      }),
    },
  },
  {
    name: 'parent-home-odia',
    who: 'parent',
    phone: true,
    path: () => '/family',
    respond: {
      path: '/api/v1/system/bootstrap',
      edit: (b) => ({
        ...b,
        user: { ...b.user, locale: 'or' },
        settings: { ...b.settings, parentLanguages: ['hi', 'or'] },
      }),
    },
  },
  {
    name: 'parent-fees',
    who: 'parent',
    phone: true,
    path: () => '/family',
    act: () => `await scrollTo('school fees', 'To pay today', 'Fees');`,
  },
  {
    name: 'parent-transport',
    who: 'parent',
    phone: true,
    path: () => '/family',
    act: () => `await scrollTo(' present', 'School bus');`,
  },
  { name: 'visitors', who: 'office', path: () => '/visitors' },
  { name: 'health-alerts', who: 'kavya', path: (c) => `/student-health?section=${c.ids.s8A}` },
  {
    name: 'health-profile',
    who: 'nurse',
    path: (c) => `/students/${c.ids.aarav}`,
    act: () => `await wait(600); await scrollTo('Health');`,
  },
  {
    name: 'health-suggestions',
    who: 'nurse',
    path: () => '/student-health/suggestions',
    act: () => `await clickFirst('main ul button'); await wait(900);`,
  },
  { name: 'health-visits', who: 'nurse', path: () => '/student-health/visits' },
  {
    name: 'health-records',
    who: 'nurse',
    path: (c) => `/students/${c.ids.aarav}`,
    act: () => `await wait(600); await scrollTo('Vaccinations');`,
  },
  {
    name: 'parent-health',
    who: 'parent',
    phone: true,
    path: () => '/family',
    act: () => `await scrollTo('What the school knows');`,
  },
  { name: 'library-books', who: 'librarian', path: () => '/library-books' },
  { name: 'library-book', who: 'librarian', path: (c) => `/library-books/${c.ids.book}` },
  {
    name: 'library-desk',
    who: 'librarian',
    path: (c) => `/library-books/desk?kind=student&id=${c.ids.aarav}`,
  },
  {
    name: 'library-labels',
    who: 'librarian',
    path: () => '/library-books/labels',
    height: 900,
  },
  { name: 'library-overdue', who: 'librarian', path: () => '/library-books/loans?view=overdue' },
  {
    name: 'library-fine',
    who: 'librarian',
    path: () => '/library-books/loans?view=overdue',
    act: () => `await clickFirst('[aria-label^="Return "]'); await wait(800);`,
  },
  { name: 'hostel-rooms', who: 'warden', path: () => '/hostel', height: 1100 },
  { name: 'hostel-rollcall', who: 'warden', path: () => '/hostel/roll-call' },
  { name: 'hostel-outings', who: 'warden', path: () => '/hostel/outings' },
  { name: 'inventory-store', who: 'store', path: () => '/inventory' },
  { name: 'inventory-writeoffs', who: 'principal', path: () => '/inventory/write-offs' },
  { name: 'inventory-assets', who: 'store', path: () => '/inventory/assets' },
  { name: 'payroll-salaries', who: 'accountant', path: () => '/payroll' },
  { name: 'payroll-setup', who: 'accountant', path: () => '/payroll/setup' },
  { name: 'payroll-run', who: 'accountant', path: () => '/payroll/runs' },
  { name: 'payroll-my', who: 'kavya', path: () => '/payroll/my' },
  { name: 'payroll-bank', who: 'accountant', path: () => '/payroll/bank' },
  { name: 'privacy-consents', who: 'principal', path: () => '/privacy' },
  { name: 'expenses-list', who: 'principal', path: () => '/expenses' },
  { name: 'staff-attendance', who: 'office', path: () => '/staff-attendance' },
  { name: 'service-book', who: 'office', path: () => '/service-book' },
  { name: 'service-book-my', who: 'kavya', path: () => '/service-book/me' },
  { name: 'reports-income-expense', who: 'principal', path: () => '/reports' },
  {
    name: 'parent-library-books',
    who: 'parent',
    phone: true,
    path: () => '/family',
    act: () => `await scrollTo('Library books');`,
  },
  {
    name: 'visitor-pickup',
    who: 'office',
    path: (c) => `/visitors/pickup?student=${c.ids.aarav}`,
    height: 1000,
  },
  { name: 'gate-passes', who: 'office', path: () => '/visitors/passes', height: 1000 },
  {
    name: 'visitor-check-in',
    who: 'office',
    phone: true,
    path: () => '/visitors',
    act: () => `await click('Check in'); await wait(700);`,
  },
  { name: 'fee-structure', who: 'accountant', path: () => '/fees/structure' },
  { name: 'installments', who: 'accountant', path: () => '/fees/installments', height: 1050 },
  { name: 'concessions', who: 'accountant', path: () => '/fees/concessions' },
  {
    name: 'fee-counter',
    who: 'accountant',
    path: () => '/fees/collect',
    height: 1000,
    act: (c) =>
      `await type('input', ${JSON.stringify(c.dueStudent)}); await wait(1200); await clickFirst('ul li button'); await wait(1500);`,
  },
  {
    name: 'receipt',
    who: 'accountant',
    path: (c) => `/fees/receipts/${c.ids.receiptId}`,
    height: 1100,
  },
  { name: 'cashbook', who: 'accountant', path: () => '/fees/cashbook', height: 1000 },
  { name: 'defaulters', who: 'accountant', path: () => '/fees/reports?tab=defaulters' },
  { name: 'reconciliation', who: 'accountant', path: () => '/fees/reconciliation' },
  {
    name: 'datesheet',
    who: 'office',
    path: (c) => `/exams/${c.ids.hyId}`,
    act: () => `await pick(0, 'Class 8'); await wait(1200);`,
  },
  { name: 'marks', who: 'kavya', path: (c) => `/exams/${c.ids.hyId}/marks` },
  { name: 'grading', who: 'office', path: () => '/exams/grading' },
  {
    name: 'result-sheet',
    who: 'principal',
    path: (c) => `/exams/results/${c.ids.resultId}?section=${c.ids.s8A}`,
    height: 1000,
  },
];

// ---------- Small helpers ----------

function loadEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of readFileSync(join(root, '.env'), 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]!] = m[2]!.replace(/^['"]|['"]$/g, '');
  }
  return out;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(url: string, what: string, ms = 300_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {
      /* not up yet */
    }
    await sleep(500);
  }
  throw new Error(`${what} did not start (${url})\n${logs.map((l) => l()).join('\n')}`);
}
const children: ChildProcess[] = [];
const logs: Array<() => string> = [];
function start(cmd: string, args: string[], env: NodeJS.ProcessEnv, cwd = root) {
  const p = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  p.stdout!.on('data', (d) => (log = (log + d).slice(-4000)));
  p.stderr!.on('data', (d) => (log = (log + d).slice(-4000)));
  p.on('exit', (code) => {
    if (code && !stopping) console.error(`  ✗ ${cmd} ${args.join(' ')} exited ${code}\n${log}`);
  });
  children.push(p);
  logs.push(() => `--- ${cmd} ${args.join(' ')}\n${log}`);
  return p;
}
let stopping = false;
function stopAll() {
  stopping = true;
  for (const p of children)
    try {
      process.kill(-p.pid!, 'SIGTERM');
    } catch {
      /* gone */
    }
}

/** A minimal DevTools-protocol client for one page. */
class Page {
  private n = 0;
  console: string[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onPaused?: (p: Record<string, any>) => Promise<void>;
  private waits = new Map<number, (v: { result?: unknown; error?: { message: string } }) => void>();
  private constructor(private ws: WebSocket) {
    ws.addEventListener('message', (e) => {
      const msg = JSON.parse(String(e.data)) as {
        id?: number;
        method?: string;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        params?: Record<string, any>;
        result?: unknown;
        error?: { message: string };
      };
      if (msg.id) this.waits.get(msg.id)?.(msg);
      else if (
        msg.method === 'Runtime.consoleAPICalled' &&
        ['error', 'warning'].includes(msg.params!.type)
      )
        this.console.push(
          msg
            .params!.args.map(
              (x: { value?: unknown; description?: string }) => x.value ?? x.description,
            )
            .join(' '),
        );
      else if (msg.method === 'Fetch.requestPaused') void this.onPaused?.(msg.params!);
      else if (msg.method === 'Runtime.exceptionThrown')
        this.console.push(msg.params!.exceptionDetails?.exception?.description ?? 'exception');
      else if (msg.method === 'Network.loadingFailed')
        this.console.push(`network: ${msg.params!.errorText}`);
    });
  }
  static async open(): Promise<Page> {
    const url = `http://127.0.0.1:${CDP_PORT}/json/new?about:blank`; // Chrome on this computer
    // nosemgrep: typescript.react.security.react-insecure-request.react-insecure-request
    const res = await fetch(url, { method: 'PUT' });
    const t = (await res.json()) as {
      webSocketDebuggerUrl: string;
    };
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r, j) => {
      ws.addEventListener('open', r);
      ws.addEventListener('error', j);
    });
    return new Page(ws);
  }
  send<T = Record<string, unknown>>(method: string, params: object = {}): Promise<T> {
    const id = ++this.n;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) =>
      this.waits.set(id, (m) =>
        m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result as T),
      ),
    );
  }
  async eval<T = unknown>(expression: string): Promise<T> {
    const r = await this.send<{
      result: { value?: T };
      exceptionDetails?: { exception?: { description?: string } };
    }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails)
      throw new Error(r.exceptionDetails.exception?.description ?? 'page error');
    return r.result.value as T;
  }
  /** Settled: page loaded, real text on screen, no skeletons or busy markers for ~1 s (max 20 s). */
  settle() {
    return this.eval<string>(`(async () => {
      const text = () => (document.querySelector('main') || document.body).innerText.trim();
      const busy = () => document.readyState !== 'complete' || text().length < 20 ||
        document.querySelector('.animate-shimmer, .animate-pulse, [aria-busy="true"]');
      const end = Date.now() + 20000; let calm = 0;
      while (Date.now() < end && calm < 7) { calm = busy() ? 0 : calm + 1; await new Promise(r => setTimeout(r, 150)); }
      await document.fonts.ready;
      const t = document.body.innerText;
      return /couldn.t start|Failed to fetch|Something went wrong/i.test(t) ? 'broken' : calm >= 7 ? 'ok' : 'slow';
    })()`);
  }
  async goto(url: string) {
    for (let attempt = 0; attempt < 2; attempt++) {
      await this.send('Page.navigate', { url });
      await sleep(500);
      const state = await this.settle();
      if (state === 'ok') return;
      if (attempt === 1)
        throw new Error(`page ${state === 'broken' ? 'shows an error' : 'never settled'}: ${url}`);
    }
  }
}

/** In-page helpers the shots' `act` scripts use. */
const HELPERS = `
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const setNative = (el, v) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
};
const pick = async (i, text) => {
  const s = document.querySelectorAll('main select')[i] || document.querySelectorAll('select')[i];
  if (!s) throw new Error('no select ' + i);
  const o = [...s.options].find(o => o.text.trim() === text) || [...s.options].find(o => o.text.includes(text));
  if (!o) throw new Error('no option ' + text);
  setNative(s, o.value);
};
const type = async (sel, text) => {
  const el = document.querySelector('[role="dialog"] ' + sel) || document.querySelector('main ' + sel) || document.querySelector(sel);
  el.focus(); setNative(el, text);
};
const click = async (text) => {
  const el = [...document.querySelectorAll('button, a')].find(b => b.textContent.trim().includes(text));
  if (!el) throw new Error('no button ' + text);
  el.click();
};
const clickFirst = async (sel) => { const el = document.querySelector(sel); if (!el) throw new Error('none ' + sel); el.click(); };
const key = async (k, mod) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: !!mod, metaKey: false, bubbles: true }));
const scrollTo = async (...texts) => {
  for (const t of texts) {
    const el = [...document.querySelectorAll('h2, h3, p, span, div')].find(e => e.childElementCount === 0 && e.textContent.trim().includes(t));
    if (el) { (el.closest('section, article, [class*="card"]') || el).scrollIntoView({ block: 'start' }); window.scrollBy(0, -12); return; }
  }
};
`;

// ---------- Run ----------

async function main() {
  const env = loadEnv();
  // The in-process seed reads its settings (JWT_SECRET…) from process.env, like the API.
  for (const [k, v] of Object.entries(env)) process.env[k] ??= v;
  const base = process.env.TEST_DATABASE_URL ?? env.TEST_DATABASE_URL;
  if (!base)
    throw new Error(
      'TEST_DATABASE_URL is needed: the demo school lives in a schema of the test database.',
    );
  if (base === (process.env.DATABASE_URL ?? env.DATABASE_URL))
    throw new Error('TEST_DATABASE_URL must differ from DATABASE_URL.');
  const url = new URL(base);
  url.searchParams.set('schema', 'manual_demo');
  const dbUrl = url.toString();
  const files = mkdtempSync(join(tmpdir(), 'usms-manual-files-'));
  const prismaEnv = { ...process.env, DATABASE_URL: dbUrl, PRISMA_HIDE_UPDATE_MESSAGE: '1' };

  for (const port of reuse ? [CDP_PORT] : [API_PORT, WEB_PORT, CDP_PORT]) {
    const busy = await fetch(`http://127.0.0.1:${port}/`).then(
      () => true,
      () => false,
    );
    if (busy)
      throw new Error(`Port ${port} is in use (an earlier run still going?). Stop it first.`);
  }
  let seeded: { ids: Ctx['ids']; dueStudent: string };
  if (reuse) {
    seeded = JSON.parse(readFileSync(SAVED, 'utf8'));
    console.log('· Reusing the demo school of the last run');
  } else {
    console.log('· Fresh demo database (schema manual_demo of the test database)');
    execFileSync('pnpm', ['exec', 'prisma', 'db', 'execute', '--stdin'], {
      cwd: root,
      input: 'DROP SCHEMA IF EXISTS "manual_demo" CASCADE;',
      env: { ...prismaEnv, DATABASE_URL: base },
      stdio: ['pipe', 'ignore', 'inherit'],
    });
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: root,
      env: prismaEnv,
      stdio: ['ignore', 'ignore', 'inherit'],
    });

    console.log('· Seeding the demo school');
    const t0 = Date.now();
    seeded = await seedDemoSchool(dbUrl, files);
    writeFileSync(SAVED, JSON.stringify(seeded));
    console.log(`  seeded in ${Math.round((Date.now() - t0) / 1000)} s`);
  }
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  // Attendance screens show the last school day (no Sundays, 2nd and 4th Saturdays: demo-school.ts).
  let lastSchoolDay = today;
  for (;;) {
    const d = new Date(`${lastSchoolDay}T00:00:00Z`);
    const nthSat = d.getUTCDay() === 6 ? Math.ceil(d.getUTCDate() / 7) : 0;
    if (d.getUTCDay() !== 0 && nthSat !== 2 && nthSat !== 4) break;
    d.setUTCDate(d.getUTCDate() - 1);
    lastSchoolDay = d.toISOString().slice(0, 10);
  }
  const c: Ctx = { ids: seeded.ids, dueStudent: seeded.dueStudent, today: lastSchoolDay };

  console.log(
    reuse ? '· Starting Chrome' : '· Building the web app; starting it, the API and Chrome',
  );
  const runEnv = {
    ...process.env,
    ...env,
    NODE_ENV: 'development',
    DATABASE_URL: dbUrl,
    API_PORT: String(API_PORT),
    CORS_ORIGINS: WEB,
    FILES_DIR: files,
    SMS_DRIVER: 'console',
    EMAIL_DRIVER: 'console',
    DEFAULT_SCHOOL: 'default',
    LOG_LEVEL: 'warn',
    AUTH_RATE_LIMIT_PER_MIN: '10000',
    VITE_API_PROXY: `http://127.0.0.1:${API_PORT}`,
    // Same-origin calls through the proxy (the .env value points at the dev API).
    VITE_API_URL: '',
  };
  if (!reuse) {
    start(join(root, 'node_modules/.bin/tsx'), ['src/main.ts'], runEnv, join(root, 'apps/api'));
    // A production build (one bundle) loads fast and the same every time; the dev server's
    // hundreds of modules can outlast the page wait on a busy machine. Preview proxies /api.
    const vite = join(root, 'apps/web/node_modules/.bin/vite');
    const webOut = join(tmpdir(), 'usms-manual-web');
    execFileSync(vite, ['build', '--outDir', webOut, '--emptyOutDir'], {
      cwd: join(root, 'apps/web'),
      env: runEnv,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    start(
      vite,
      ['preview', '--outDir', webOut, '--port', String(WEB_PORT), '--strictPort'],
      runEnv,
      join(root, 'apps/web'),
    );
  }
  const chrome =
    process.env.CHROME_PATH ??
    ['google-chrome', 'google-chrome-stable', 'chromium'].find((b) => {
      try {
        execFileSync('which', [b], { stdio: 'ignore' });
        return true;
      } catch {
        return false;
      }
    });
  if (!chrome) throw new Error('No Chrome found (set CHROME_PATH).');
  const profile = mkdtempSync(join(tmpdir(), 'usms-manual-chrome-'));
  start(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    process.env,
  );
  await waitFor(`http://127.0.0.1:${API_PORT}/health`, 'API');
  await waitFor(`${WEB}/login`, 'web app');
  await waitFor(`http://127.0.0.1:${CDP_PORT}/json/version`, 'Chrome');

  const page = await Page.open();
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Network.enable');
  await page.send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-reduced-motion', value: 'reduce' },
      { name: 'prefers-color-scheme', value: 'light' },
    ],
  });
  // Light theme before the app's first paint, and "Not now" on the two-step sign-in prompt.
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try { localStorage.setItem('usms.theme', 'light'); sessionStorage.setItem('usms.two-step.skip', 'yes'); } catch {}`,
  });

  mkdirSync(images, { recursive: true });
  // A full run starts clean, so a failed shot never leaves an old picture behind.
  if (!only.length)
    for (const f of readdirSync(images)) if (f.endsWith('.png')) rmSync(join(images, f));
  let signedIn: Who | undefined;
  const failed: string[] = [];
  for (const s of SHOTS.filter((x) => !only.length || only.includes(x.name))) {
    page.console.length = 0;
    try {
      const width = s.phone ? 390 : 1360;
      const height = s.phone ? 844 : (s.height ?? 860);
      await page.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: s.phone ? 3 : 1.5,
        mobile: !!s.phone,
      });
      if (signedIn !== s.who) {
        await page.send('Network.clearBrowserCookies');
        await page.goto(`${WEB}/login`);
        if (s.who) {
          const ok =
            await page.eval<boolean>(`fetch('/api/v1/auth/login', { method: 'POST', credentials: 'include',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email: ${JSON.stringify(DEMO_USERS[s.who])}, password: ${JSON.stringify(DEMO_PASSWORD)} }) }).then(r => r.ok)`);
          if (!ok) throw new Error(`could not sign in as ${s.who}`);
        }
        signedIn = s.who;
      }
      if (s.respond) {
        const { edit } = s.respond;
        page.onPaused = async (p) => {
          const r = await page.send<{ body: string; base64Encoded: boolean }>(
            'Fetch.getResponseBody',
            { requestId: p.requestId },
          );
          const text = r.base64Encoded ? Buffer.from(r.body, 'base64').toString('utf8') : r.body;
          await page.send('Fetch.fulfillRequest', {
            requestId: p.requestId,
            responseCode: p.responseStatusCode ?? 200,
            responseHeaders: [{ name: 'content-type', value: 'application/json' }],
            body: Buffer.from(JSON.stringify(edit(JSON.parse(text)))).toString('base64'),
          });
        };
        await page.send('Fetch.enable', {
          patterns: [{ urlPattern: `*${s.respond.path}`, requestStage: 'Response' }],
        });
      }
      await page.goto(`${WEB}${s.path(c)}`);
      if (s.who && (await page.eval<string>('location.pathname')).startsWith('/login'))
        throw new Error(`not signed in as ${s.who} (sent back to the sign-in page)`);
      if (s.act) await page.eval(`(async () => { ${HELPERS}\n${s.act(c)} })()`);
      // Dialogs and panels opened by the action load their own data: wait for them too.
      if (s.act && (await page.settle()) !== 'ok')
        throw new Error('the screen never settled after its action');
      await sleep(350);
      const shot = await page.send<{ data: string }>('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(images, `${s.name}.png`), Buffer.from(shot.data, 'base64'));
      console.log(`  + ${s.name}.png`);
    } catch (e) {
      failed.push(s.name);
      const dbg = join(tmpdir(), `usms-manual-${s.name}.fail.png`);
      try {
        const shot = await page.send<{ data: string }>('Page.captureScreenshot', { format: 'png' });
        writeFileSync(dbg, Buffer.from(shot.data, 'base64'));
        const text = await page.eval<string>('document.body.innerText.slice(0, 200)');
        console.error(
          `    page text: ${JSON.stringify(text)}\n    console: ${page.console.slice(-6).join(' | ')}\n    picture: ${dbg}`,
        );
      } catch {
        /* best effort */
      }
      console.error(`  ✗ ${s.name}: ${(e as Error).message}`);
    } finally {
      if (s.respond) {
        page.onPaused = undefined;
        await page.send('Fetch.disable').catch(() => undefined);
      }
    }
  }
  stopAll();
  rmSync(files, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true });
  if (failed.length) {
    console.error(`✗ ${failed.length} screenshot(s) failed: ${failed.join(', ')}`);
    process.exit(1);
  }
  console.log('✓ Screenshots taken. Next: pnpm manual:build');
  process.exit(0);
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
  process.on(sig, () => {
    stopAll();
    process.exit(130);
  });
main().catch((e) => {
  console.error(`✗ ${(e as Error).message}`);
  stopAll();
  process.exit(1);
});
