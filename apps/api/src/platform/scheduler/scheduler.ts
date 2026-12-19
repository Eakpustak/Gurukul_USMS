import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db/index.js';
import type { ModuleRegistry } from '../registry/registry.js';
import type { BillingAccess } from '../billing-access.js';
import { allSchools } from '../schools.js';
import { tenant } from '../tenant.js';

interface DailyJob {
  name: string;
  moduleKey: string;
  /** Not before this hour of the IST day. */
  hourIst: number;
  run: (log?: FastifyBaseLogger) => Promise<void>;
  /** Runs even while the module is view only: erasure the law requires. */
  evenReadOnly: boolean;
}

const istParts = (d: Date) => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      hour12: false,
    }).format(d),
  );
  return { day, hour };
};

const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

/**
 * Daily per-school jobs registered by modules (docs/ARCHITECTURE.md §5.5). A stopgap until
 * pg-boss: every API instance ticks; a `scheduled_runs` row claims a job for a school and IST
 * day, so it runs once whatever the number of instances. Jobs of a disabled module don't run.
 */
export class Scheduler {
  private jobs: DailyJob[] = [];
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private db: Db,
    private registry: ModuleRegistry,
    private billing: BillingAccess,
  ) {}

  /** Register a job that runs once a day per school, after `hourIst` (default 09:00 IST). */
  daily(
    name: string,
    moduleKey: string,
    run: DailyJob['run'],
    hourIst = 9,
    { evenReadOnly = false } = {},
  ) {
    if (this.jobs.some((j) => j.name === name)) return;
    this.jobs.push({ name, moduleKey, hourIst, run, evenReadOnly });
  }

  private platformJobs: Array<{ name: string; run: (now: Date) => Promise<unknown> }> = [];

  /** Platform work on every tick, outside any school (e.g. erasing deleted schools). Must be idempotent. */
  everyTick(name: string, run: (now: Date) => Promise<unknown>) {
    if (!this.platformJobs.some((j) => j.name === name)) this.platformJobs.push({ name, run });
  }

  /** One pass over every school. Exposed for tests (with a chosen `now`). */
  async tick(log?: FastifyBaseLogger, now = new Date()): Promise<void> {
    for (const job of this.platformJobs) {
      try {
        await job.run(now);
      } catch (err) {
        log?.error({ err, job: job.name }, 'platform job failed');
      }
    }
    const { day, hour } = istParts(now);
    const due = this.jobs.filter((j) => hour >= j.hourIst);
    if (!due.length) return;
    for (const school of await allSchools(this.db)) {
      for (const job of due) {
        await tenant.run(school.id, async () => {
          if (!this.registry.isEnabled(job.moduleKey)) return;
          // Not claimed, so it runs the same day if the school pays.
          if (!job.evenReadOnly && this.billing.isReadOnly(job.moduleKey, now)) return;
          let runId: string;
          try {
            runId = (
              await this.db.scheduledRun.create({
                data: { job: job.name, day: new Date(`${day}T00:00:00Z`) },
                select: { id: true },
              })
            ).id;
          } catch (e) {
            if (isUniqueViolation(e)) return; // already ran (or running) today
            throw e;
          }
          try {
            await job.run(log);
            await this.db.scheduledRun.update({
              where: { id: runId },
              data: { finishedAt: new Date() },
            });
          } catch (err) {
            log?.error({ err, job: job.name, schoolId: school.id }, 'scheduled job failed');
            await this.db.scheduledRun.update({
              where: { id: runId },
              data: { finishedAt: new Date(), error: String(err).slice(0, 1000) },
            });
          }
        });
      }
    }
  }

  /** Runs a job now in the current school (tests, manual triggers); no claim. */
  async runNow(name: string, log?: FastifyBaseLogger) {
    const job = this.jobs.find((j) => j.name === name);
    if (!job) throw new Error(`No scheduled job ${name}`);
    await job.run(log);
  }

  start(log: FastifyBaseLogger, intervalMs = 10 * 60_000): void {
    if (this.timer) return;
    let running = false;
    const go = () => {
      if (running) return;
      running = true;
      this.tick(log)
        .catch((err) => log.error({ err }, 'scheduler tick failed'))
        .finally(() => {
          running = false;
        });
    };
    this.timer = setInterval(go, intervalMs);
    this.timer.unref();
    go();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
