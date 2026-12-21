/**
 * pnpm exec tsx tools/ui-audit/crawl.ts <state-dir> [--only=/path,/path] [--workers=2] [--again]
 *   [--landscape]
 *
 * Opens every route of the app started by serve.ts, as a role that may see it, in headless Chrome:
 * measures it at eleven widths, saves pictures at 360, 768 and 1280, opens its dialogs at 360 and
 * runs axe (path in AXE_PATH) in light and dark. One JSON per route in <state-dir>/pages.
 * Routes already done are skipped, so a stopped run carries on. `--landscape` measures phones turned
 * sideways instead (M11), with no axe or dialogs, into <state-dir>/landscape.
 */
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const state = resolve(process.argv[2]!);
const opt = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const again = process.argv.includes('--again');
const landscape = process.argv.includes('--landscape');
/** Phones on their side: small, medium and large. */
const LANDSCAPE: Array<[number, number]> = [
  [640, 360],
  [740, 360],
  [915, 412],
];
const PAGES = landscape ? 'landscape' : 'pages';
// The same UI_AUDIT_RUN as serve.ts.
const run = Number(process.env.UI_AUDIT_RUN ?? 1);
const WEB = `http://localhost:${5317 + run * 10}`;
const API = `http://127.0.0.1:${4317 + run * 10}/api/v1`;
const PORT = 9337 + run * 10;
const WIDTHS = [320, 360, 375, 390, 412, 430, 600, 768, 1024, 1280, 1440];
const axe = process.env.AXE_PATH ? readFileSync(process.env.AXE_PATH, 'utf8') : '';
const { DEMO_USERS, DEMO_PASSWORD } = await import('../manual/demo-school.js');
const demo = JSON.parse(readFileSync(join(state, 'demo.json'), 'utf8'));
for (const d of [PAGES, 'shots']) mkdirSync(join(state, d), { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- Routes, from the real module files ----------
type Route = { module: string; path: string; title: string; perm: string; public?: boolean };
const routes: Route[] = [
  { module: 'core', path: '/login', title: 'Sign in', perm: '', public: true },
  { module: 'core', path: '/delete-account', title: 'Delete account', perm: '', public: true },
  { module: 'core', path: '/privacy-policy', title: 'Privacy policy', perm: '', public: true },
  { module: 'core', path: '/terms', title: 'Terms of service', perm: '', public: true },
  { module: 'platform', path: '/platform', title: 'Platform console', perm: '', public: true },
  { module: 'core', path: '/', title: 'Dashboard', perm: '' },
  { module: 'core', path: '/modules', title: 'Modules', perm: 'system:module:read' },
  { module: 'core', path: '/roles', title: 'Roles', perm: 'ADMIN' },
  { module: 'core', path: '/audit', title: 'Audit log', perm: 'ADMIN' },
  { module: 'core', path: '/calendar', title: 'School calendar', perm: 'ADMIN' },
  { module: 'core', path: '/profile', title: 'Profile', perm: '' },
  { module: 'core', path: '/settings', title: 'Settings', perm: 'ADMIN' },
  { module: 'core', path: '/settings/app-poster', title: 'App poster', perm: 'ADMIN' },
];
const mods = join(root, 'apps/web/src/modules');
for (const k of readdirSync(mods)) {
  const f = join(mods, k, 'module.client.ts');
  if (!existsSync(f)) continue;
  const m = (await import(pathToFileURL(f).href)).default;
  for (const r of m.routes ?? [])
    routes.push({ module: m.key, path: r.path, title: r.title, perm: r.permission ?? '' });
  for (const r of m.publicRoutes ?? [])
    routes.push({ module: m.key, path: r.path, title: r.path, perm: '', public: true });
}

// ---------- Who may see what ----------
type Role = keyof typeof DEMO_USERS;
const ORDER: Role[] = [
  'principal',
  'admin',
  'office',
  'accountant',
  'kavya',
  'librarian',
  'nurse',
  'warden',
  'store',
  'gate',
  'parent',
];
const perms = new Map<Role, Set<string>>();
const tokens = new Map<Role, string>();
const get = async (role: Role, path: string) =>
  (await fetch(API + path, { headers: { authorization: `Bearer ${tokens.get(role)}` } })).json();
for (const r of ORDER) {
  const res = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: DEMO_USERS[r], password: DEMO_PASSWORD }),
  });
  const body = (await res.json()) as { accessToken?: string };
  if (!body.accessToken)
    throw new Error(`sign-in failed for ${r}: ${JSON.stringify(body).slice(0, 200)}`);
  tokens.set(r, body.accessToken);
  perms.set(r, new Set((await get(r, '/system/bootstrap')).permissions));
}
const holds = (r: Role, p: string) =>
  [...perms.get(r)!].some((x) => x === p || x.startsWith(`${p}:`));
const may = (r: Role, p: string) => !p || (p === 'ADMIN' ? r === 'admin' : holds(r, p));
/** Who does the daily work in a module, so the page shows its actions. */
const DOES: Record<string, Role[]> = {
  fees: ['accountant'],
  expenses: ['accountant'],
  payroll: ['accountant'],
  diary: ['kavya'],
  homework: ['kavya'],
  library: ['kavya'],
  attendance: ['kavya'],
  'library-books': ['librarian'],
  health: ['nurse'],
  hostel: ['warden'],
  inventory: ['store'],
};
const pick = (r: Route) =>
  [
    ...(/:child:|^\/family/.test(r.perm + r.path) ? ['parent' as Role] : []),
    ...(DOES[r.module] ?? []),
    'office' as Role,
    ...ORDER,
  ].find((x) => may(x, r.perm)) ?? null;
const list = async (r: Role, p: string) => {
  const b = await get(r, p);
  return (b.data ?? b.items ?? b.rows ?? (Array.isArray(b) ? b : [])) as Array<
    Record<string, string>
  >;
};
const first = async (r: Role, p: string, k = 'id') => (await list(r, p).catch(() => []))[0]?.[k];
const D = demo.ids;
const real: Record<string, string | undefined> = {
  // A written page, not today's empty one.
  ...(opt('diary') ? { '/diary': `/diary?section=${D.s8A}&date=${opt('diary')}` } : {}),
  '/certificates/$id/print': `/certificates/${D.certId}/print`,
  '/notices/messages/$id': await first('office', '/notices/messages').then(
    (i) => i && `/notices/messages/${i}`,
  ),
  '/notices/$id': await first('principal', '/notices').then((i) => i && `/notices/${i}`),
  '/exams/results/$resultId': `/exams/results/${D.resultId}?section=${D.s8A}`,
  '/exams/$id': `/exams/${D.hyId}`,
  '/exams/$id/marks': `/exams/${D.hyId}/marks`,
  '/family/receipts/$studentId/$id': `/family/receipts/${D.aarav}/${D.receiptId}`,
  '/fees/receipts/$id': `/fees/receipts/${D.receiptId}`,
  '/pay/$school': '/pay/default',
  '/library-books/$titleId': `/library-books/${D.book}`,
  '/privacy/requests/$requestId': await first('principal', '/privacy/requests').then(
    (i) => i && `/privacy/requests/${i}`,
  ),
  '/staff/$id': `/staff/${D.kavya}`,
  '/family/$card': '/family/diary.child',
  '/students/$id': `/students/${D.aarav}`,
  '/verify/$code': '/verify/unknown-code',
};

// ---------- Chrome ----------
const chrome = spawn(
  process.env.CHROME_PATH ?? 'google-chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${mkdtempSync(join(state, 'chrome-'))}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);
const stop = (code: number) => {
  chrome.kill();
  process.exit(code);
};
for (let i = 0; ; i++) {
  if (
    await fetch(`http://127.0.0.1:${PORT}/json/version`).then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  if (i > 200) throw new Error('Chrome did not start');
  await sleep(300);
}
/* eslint-disable @typescript-eslint/no-explicit-any -- raw DevTools messages */
type Cdp = {
  send: (m: string, p?: object, s?: string) => Promise<any>;
  on: (f: (m: any) => void) => void;
};
/* eslint-enable @typescript-eslint/no-explicit-any */
async function connect(): Promise<Cdp> {
  const v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let n = 0;
  const waits = new Map<number, (m: { result: unknown }) => void>();
  const subs: Array<(m: unknown) => void> = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(String(e.data));
    if (m.id) waits.get(m.id)?.(m);
    else for (const s of subs) s(m);
  });
  return {
    on: (f) => void subs.push(f),
    send: (method, params = {}, sessionId) =>
      new Promise((res, rej) => {
        const id = ++n;
        const t = setTimeout(() => rej(new Error(`${method} timed out`)), 60_000);
        waits.set(id, (m) => (clearTimeout(t), res(m.result)));
        ws.send(JSON.stringify({ id, method, params, sessionId }));
      }),
  };
}

const signIn = (role: Role) =>
  `fetch('/api/v1/auth/login', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: ${JSON.stringify(JSON.stringify({ email: DEMO_USERS[role], password: DEMO_PASSWORD }))} }).then(x => x.ok)`;

/** Runs in the page: everything that can be measured without a person looking. */
const MEASURE = `(() => {
  const W = document.documentElement.clientWidth, seen = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.opacity !== '0' && !e.closest('.sr-only'); };
  const name = (e) => (e.getAttribute('aria-label') || e.innerText || e.getAttribute('placeholder') || e.id || e.tagName).trim().replace(/\\s+/g, ' ').slice(0, 40);
  const scroller = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return p; return null; };
  const all = [...document.querySelectorAll('body *')].filter(seen);
  const controls = all.filter(e => e.matches('button, a[href], select, input:not([type=hidden]), textarea, [role=tab], [role=switch]'));
  const inMain = controls.filter(e => e.closest('main'));
  const box = (e) => { const l = e.matches('input[type=checkbox],input[type=radio]') && e.closest('label'); return (l || e).getBoundingClientRect(); };
  const inline = (e) => e.tagName === 'A' && getComputedStyle(e).display === 'inline';
  // What a finger can hit: a tick box through its label, a switch through its wider hidden edge.
  const tap = (e) => { const r = box(e); if (e.getAttribute('role') === 'switch') return { width: r.width + 20, height: r.height + 20 }; const l = e.matches('input[type=checkbox], input[type=radio]') && e.closest('label'); return l ? box(l) : r; };
  const small = (n) => inMain.filter(e => !inline(e)).filter(e => { const r = tap(e); return r.height < n || r.width < n; });
  const tables = [...document.querySelectorAll('main table')].filter(seen).map(t => { const s = scroller(t); return { width: Math.round(t.getBoundingClientRect().width), room: Math.round((s || document.documentElement).clientWidth) }; });
  const h1 = [...document.querySelectorAll('h1')].filter(seen);
  const texts = all.filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
  const nav = document.querySelector('nav[aria-label="Quick"]');
  return {
    overflow: Math.max(0, document.documentElement.scrollWidth - W),
    offenders: document.documentElement.scrollWidth > W ? all.filter(e => e.getBoundingClientRect().right > W + 1 && !scroller(e)).slice(0, 5).map(e => e.tagName.toLowerCase() + ' ' + name(e) + ' | ' + String(e.className).slice(0, 80)) : [],
    tables: tables.filter(t => t.width > t.room + 1),
    controls: inMain.length, under24: small(24).length, under44: small(44).length, under44names: small(44).slice(0, 40).map((e) => { const r = e.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height) + ' ' + e.tagName + ' ' + name(e); }), under24names: small(24).slice(0, 6).map(name),
    clipped: inMain.filter(e => e.matches('button, a') && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX !== 'visible').slice(0, 5).map(name),
    h1: h1.map(e => ({ text: name(e), px: Math.round(parseFloat(getComputedStyle(e).fontSize)), left: Math.round(e.getBoundingClientRect().left), top: Math.round(e.getBoundingClientRect().top + scrollY) })),
    smallText: texts.filter(e => parseFloat(getComputedStyle(e).fontSize) < 12).length,
    primaries: inMain.filter(e => e.matches('button, a') && /bg-brand(?![-\\w])/.test(String(e.className))).length,
    height: document.documentElement.scrollHeight, screens: +(document.documentElement.scrollHeight / innerHeight).toFixed(1),
    quick: nav && seen(nav) ? [...nav.querySelectorAll('a,button')].map(name) : null,
  };
})()`;
const SETTLE = `(async () => { const end = Date.now() + 15000; let calm = 0; const t = () => (document.querySelector('main') || document.body).innerText.trim();
  while (Date.now() < end && calm < 5) { calm = document.readyState !== 'complete' || t().length < 15 || document.querySelector('.animate-shimmer, [aria-busy="true"]') ? 0 : calm + 1; await new Promise(r => setTimeout(r, 120)); }
  await document.fonts.ready; return calm >= 5; })()`;
const AXE = (rules: string) =>
  `axe.run(document, ${rules}).then(r => r.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, n: v.nodes.length, where: v.nodes.slice(0, 3).map(x => x.target.join(' ').slice(0, 120) + ' :: ' + (x.any[0]?.message || '').slice(0, 140)) })))`;

async function worker(queue: Array<Route & { as: Role | null; roles: Role[] }>) {
  const c = await connect();
  const { browserContextId } = await c.send('Target.createBrowserContext');
  const { targetId } = await c.send('Target.createTarget', {
    url: 'about:blank',
    browserContextId,
  });
  const { sessionId } = await c.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m: string, p?: object) => c.send(m, p, sessionId);
  let log: string[] = [];
  c.on((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Runtime.exceptionThrown')
      log.push(
        'exception: ' + String(m.params.exceptionDetails?.exception?.description).slice(0, 200),
      );
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      log.push(
        'console: ' +
          m.params.args
            .map((a: { value?: string; description?: string }) => a.value ?? a.description)
            .join(' ')
            .slice(0, 200),
      );
    if (m.method === 'Network.responseReceived' && m.params.response.status >= 400)
      log.push(
        `${m.params.response.status} ${m.params.response.url.replace(WEB, '').slice(0, 120)}`,
      );
  });
  for (const m of ['Page', 'Runtime', 'Network']) await send(`${m}.enable`);
  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try { localStorage.setItem('usms.theme', 'light'); sessionStorage.setItem('usms.two-step.skip', 'yes'); } catch {}`,
  });
  const ev = async (expression: string) => {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r?.exceptionDetails)
      throw new Error(r.exceptionDetails.exception?.description ?? 'page error');
    return r?.result?.value;
  };
  const size = async (w: number, h?: number) => {
    await send('Emulation.setDeviceMetricsOverride', {
      width: w,
      height: h ?? (w < 700 ? 800 : 900),
      deviceScaleFactor: 1,
      // A phone on its side is still a phone.
      mobile: h ? true : w < 700,
    });
    await send('Emulation.setTouchEmulationEnabled', { enabled: Boolean(h) || w < 1024 });
    await sleep(180);
  };
  const shot = async (n: string) => {
    const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
    writeFileSync(join(state, 'shots', `${n}.jpg`), Buffer.from(r.data, 'base64'));
  };
  let signedIn: Role | null | undefined;
  for (let r = queue.shift(); r; r = queue.shift()) {
    const slug = r.path === '/' ? `home-${r.as}` : r.path.slice(1).replace(/[^\w-]+/g, '_');
    const file = join(state, PAGES, `${slug}.json`);
    if (existsSync(file) && !again) continue;
    const out: Record<string, unknown> = { ...r, slug };
    const t0 = Date.now();
    try {
      const path = real[r.path] ?? (r.path.includes('$') ? undefined : r.path);
      if (!path) throw new Error('no record of this kind in the demo school');
      if (!r.public && !r.as) throw new Error('no demo role may open it');
      await size(1280);
      if (signedIn !== r.as) {
        await send('Network.clearBrowserCookies');
        await send('Page.navigate', { url: `${WEB}/login` });
        await sleep(500);
        await ev(SETTLE);
        if (r.as) await ev(signIn(r.as));
        signedIn = r.as;
      }
      log = [];
      await send('Page.navigate', { url: WEB + path });
      await sleep(400);
      out.settled = await ev(SETTLE);
      // The sign-in page's own refresh can cross with ours: sign in once more.
      if (r.as && (await ev('location.pathname')) === '/login') {
        await ev(signIn(r.as));
        await send('Page.navigate', { url: WEB + path });
        await sleep(400);
        out.settled = await ev(SETTLE);
        if ((await ev('location.pathname')) === '/login') throw new Error('could not sign in');
      }
      out.at = await ev('location.pathname');
      out.text = await ev(
        `(document.querySelector('main') || document.body).innerText.slice(0, 160)`,
      );
      const sizes: Record<string, unknown> = {};
      if (landscape) {
        for (const [w, h] of LANDSCAPE) {
          await size(w, h);
          sizes[`${w}x${h}`] = await ev(MEASURE);
          if (w === 740) await shot(`${slug}-land`);
        }
        out.sizes = sizes;
      } else {
        for (const w of WIDTHS) {
          await size(w);
          sizes[w] = await ev(MEASURE);
          if ([360, 768, 1280].includes(w)) await shot(`${slug}-${w}`);
        }
        out.sizes = sizes;
        if (axe) {
          await ev(axe + ';1');
          const tags = `{ runOnly: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] }`;
          await size(1280);
          out.axe = await ev(AXE(tags));
          // Through the app's own switch, so a school's light shade is taken off as well.
          const theme = (to: string) =>
            ev(
              `(() => { const b = document.querySelector('button[aria-label="Switch to ${to} theme"]'); b?.click(); return !!b; })()`,
            );
          if (await theme('dark')) {
            await sleep(1500);
            // The picture first: it makes the browser finish the colour change before axe reads it.
            await shot(`${slug}-dark`);
            out.axeDark = await ev(
              AXE(`{ runOnly: { type: 'rule', values: ['color-contrast'] } }`),
            );
            await theme('light');
          }
          await size(360);
          await send('Page.captureScreenshot', { format: 'jpeg', quality: 1 }); // the same wait, back to light
          out.axePhone = await ev(AXE(tags));
        }
        // Dialogs at 360: buttons that open a form, never ones that act at once.
        await size(360);
        const openers = (await ev(
          `[...document.querySelectorAll('main button')].map((b, i) => [i, (b.getAttribute('aria-label') || b.innerText).trim()]).filter(([, t]) => /^(Add|New|Edit|Change|Set|Ask|Check in|Mark as|Record|Request|Upload|Loan rules|Quick|Log|Room|Block|Stops|Remarks|Co-schol)/i.test(t)).slice(0, 3)`,
        )) as Array<[number, string]>;
        const dialogs = [];
        for (const [i, label] of openers) {
          await ev(
            `(() => { const b = document.querySelectorAll('main button')[${i}]; b?.focus(); b?.click(); })()`,
          );
          await sleep(450);
          const d = await ev(
            `(() => { const d = [...document.querySelectorAll('[role=dialog]')].at(-1); if (!d) return null; const r = d.getBoundingClientRect(); const c = [...d.querySelectorAll('button, input, select, textarea')]; return { title: d.querySelector('h2')?.innerText, left: Math.round(r.left), right: Math.round(innerWidth - r.right), top: Math.round(r.top), bottom: Math.round(innerHeight - r.bottom), over: Math.max(0, d.scrollWidth - d.clientWidth), focusInside: d.contains(document.activeElement), tall: d.scrollHeight > d.clientHeight + 1, endInView: (() => { const b = [...d.querySelectorAll('button')].at(-1)?.getBoundingClientRect(); return !!b && b.top >= 0 && b.bottom <= innerHeight; })(), small: c.filter(e => { const b = e.getBoundingClientRect(); return b.height && b.height < 40 && !e.matches('[type=checkbox],[type=radio]'); }).length }; })()`,
          );
          if (!d) continue;
          await shot(`${slug}-dialog${dialogs.length + 1}`);
          await send('Input.dispatchKeyEvent', {
            type: 'keyDown',
            key: 'Escape',
            code: 'Escape',
            windowsVirtualKeyCode: 27,
          });
          await send('Input.dispatchKeyEvent', {
            type: 'keyUp',
            key: 'Escape',
            code: 'Escape',
            windowsVirtualKeyCode: 27,
          });
          await sleep(300);
          dialogs.push({
            label,
            ...d,
            closes: !(await ev(`!!document.querySelector('[role=dialog]')`)),
            focusBack: await ev(
              `document.activeElement === document.querySelectorAll('main button')[${i}]`,
            ),
          });
        }
        out.dialogs = dialogs;
      }
      out.status = 'inspected';
    } catch (e) {
      out.status = 'BLOCKED';
      out.reason = (e as Error).message;
      signedIn = undefined;
    }
    out.log = [...new Set(log)].slice(0, 12);
    out.ms = Date.now() - t0;
    writeFileSync(file, JSON.stringify(out, null, 1));
    console.log(
      `${out.status === 'inspected' ? '+' : '✗'} ${r.path} as ${r.as ?? 'visitor'} ${out.ms}ms ${out.reason ?? ''}`,
    );
  }
}

const only = opt('only')?.split(',');
const work = routes
  .flatMap((r) => {
    const roles = r.public ? [] : ORDER.filter((x) => may(x, r.perm));
    // The dashboard is different for every role: look at each.
    if (r.path === '/')
      return ORDER.filter((x) => x !== 'parent').map((as) => ({ ...r, as, roles }));
    return [{ ...r, as: r.public ? null : pick(r), roles }];
  })
  .filter((r) => !only || only.includes(r.path))
  .sort((a, b) => String(a.as).localeCompare(String(b.as)));
console.log(`${work.length} pages`);
// Two people's worth of pages: one queue from each end keeps sign-ins few.
const n = Number(opt('workers') ?? 2);
const parts = Array.from({ length: n }, (_, i) =>
  work.slice(Math.floor((i * work.length) / n), Math.floor(((i + 1) * work.length) / n)),
);
await Promise.all(parts.map(worker));
stop(0);
