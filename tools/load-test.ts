/**
 * Load test (DEVOPS.md §9): many people reading at once, e.g.
 *   LOAD_EMAIL=... LOAD_PASSWORD=... pnpm load:test --url https://staging.example --school demo --users 500 --seconds 60
 * Reads only, never writes. Each virtual user waits 1-3 s between pages, like a person.
 * Run it against staging with made-up data, from another machine. Raise API_RATE_LIMIT_PER_MIN on
 * that server first: all the virtual users come from one address.
 */
const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? (process.argv[i + 1] ?? fallback) : fallback;
};
const base = arg('url', 'http://localhost:3000').replace(/\/$/, '');
const school = arg('school', '');
const users = Number(arg('users', '500'));
const seconds = Number(arg('seconds', '60'));
const targetMs = Number(arg('p95', '300'));
const paths = arg(
  'paths',
  '/system/bootstrap,/me,/notifications,/academics/classes,/students?page=1,/staff?page=1',
).split(',');
const { LOAD_EMAIL, LOAD_PASSWORD } = process.env;
if (!LOAD_EMAIL || !LOAD_PASSWORD) {
  console.error('Set LOAD_EMAIL and LOAD_PASSWORD (a test login without two-step sign-in).');
  process.exit(2);
}
const schoolHeader: Record<string, string> = school ? { 'x-school': school } : {};

const signIn = await fetch(`${base}/api/v1/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...schoolHeader },
  body: JSON.stringify({ email: LOAD_EMAIL, password: LOAD_PASSWORD }),
});
const session = (await signIn.json()) as { accessToken?: string };
if (!session.accessToken) {
  console.error(`Couldn't sign in (${signIn.status}).`);
  process.exit(2);
}
const headers = { authorization: `Bearer ${session.accessToken}`, ...schoolHeader };

const times = new Map<string, number[]>(paths.map((p) => [p, []]));
const failures = new Map<string, number>();
const end = Date.now() + seconds * 1000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function person(n: number) {
  await wait(Math.random() * 3000); // not all in the same instant
  for (let i = n; Date.now() < end; i++) {
    const path = paths[i % paths.length]!;
    const from = performance.now();
    try {
      const r = await fetch(`${base}/api/v1${path}`, {
        headers,
        signal: AbortSignal.timeout(15_000),
      });
      await r.arrayBuffer();
      if (r.ok) times.get(path)!.push(performance.now() - from);
      else failures.set(`${path} ${r.status}`, (failures.get(`${path} ${r.status}`) ?? 0) + 1);
    } catch {
      failures.set(`${path} no answer`, (failures.get(`${path} no answer`) ?? 0) + 1);
    }
    await wait(1000 + Math.random() * 2000);
  }
}
await Promise.all(Array.from({ length: users }, (_, n) => person(n)));

const at = (sorted: number[], q: number) =>
  Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0);
const row = (name: string, list: number[]) => {
  const s = [...list].sort((a, b) => a - b);
  return { name, ok: s.length, 'p50 ms': at(s, 0.5), 'p95 ms': at(s, 0.95), 'p99 ms': at(s, 0.99) };
};
const all = [...times.values()].flat();
const failed = [...failures.values()].reduce((a, b) => a + b, 0);
const total = row('all', all);
const lines = [...[...times].map(([p, l]) => row(p, l)), total];
for (const l of lines) process.stdout.write(`${JSON.stringify(l)}\n`);
for (const [what, n] of failures) process.stdout.write(`failed: ${what} × ${n}\n`);
const share = failed / Math.max(1, failed + all.length);
const pass = all.length > 0 && share < 0.01 && total['p95 ms'] <= targetMs;
process.stdout.write(
  `${pass ? 'PASS' : 'FAIL'}: ${users} users, ${Math.round(all.length / seconds)} requests/s, ` +
    `p95 ${total['p95 ms']} ms (target ${targetMs}), ${(share * 100).toFixed(2)} % failed\n`,
);
process.exit(pass ? 0 : 1);
export {};
