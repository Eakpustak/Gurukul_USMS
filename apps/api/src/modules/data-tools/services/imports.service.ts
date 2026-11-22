import { createHash } from 'node:crypto';
import {
  mapHeaders,
  STUDENT_TEMPLATE_VERSION,
  type ImportCreateSchema,
  type ImportIssue,
  type ImportJob,
  type ImportJobDetail,
  type ImportRowOutcome,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import { DbNull } from '../../../platform/db/index.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { listYearClasses } from '../../academics/index.js';
import { getBootstrapSettings, resolveAcademicYear } from '../../core-settings/index.js';
import { studentImports, type RawRow } from '../../students/index.js';
import { dataRepo } from '../repo/data.repo.js';
import { parseSpreadsheet } from './file-parse.js';
import { studentTemplateCsv, studentTemplateXlsx } from './templates.js';

const DRY_RUN_TTL_MS = 24 * 60 * 60 * 1000;

type JobRow = NonNullable<Awaited<ReturnType<typeof dataRepo.find>>>;
type StoredRows = Array<{ row: number; raw: RawRow }>;

const summarise = (outcomes: ImportRowOutcome[]) => ({
  total: outcomes.length,
  create: outcomes.filter((o) => o.status === 'create').length,
  skip: outcomes.filter((o) => o.status === 'skip').length,
  error: outcomes.filter((o) => o.status === 'error').length,
});
const issuesOf = (outcomes: ImportRowOutcome[]): ImportIssue[] =>
  outcomes.flatMap((o) => (o.status === 'error' ? o.issues : []));

const toJob = (j: Omit<JobRow, 'rows' | 'outcomes' | 'issues'>): ImportJob => ({
  id: j.id,
  entity: j.entity,
  status: (j.status === 'validated' && j.expiresAt <= new Date()
    ? 'expired'
    : j.status) as ImportJob['status'],
  fileName: j.fileName,
  fileType: j.fileType as ImportJob['fileType'],
  templateVersion: j.templateVersion,
  onDuplicate: j.onDuplicate as ImportJob['onDuplicate'],
  summary: j.summary as ImportJob['summary'],
  ignoredColumns: j.ignoredColumns as string[],
  requestedBy: j.requestedBy,
  createdAt: j.createdAt.toISOString(),
  expiresAt: j.expiresAt.toISOString(),
  committedAt: j.committedAt?.toISOString() ?? null,
  result: (j.result as ImportJob['result']) ?? null,
});

/** CSV cell that a spreadsheet will never execute as a formula. */
const csvCell = (v: string | number | null) => {
  let s = v === null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function importsService(ctx: PlatformContext) {
  const students = studentImports(ctx);

  const jobOrFail = async (id: string) => {
    const j = await dataRepo.find(ctx.db, id);
    if (!j || j.kind !== 'import') throw errors.notFound('Import');
    return j;
  };

  const detail = (j: JobRow): ImportJobDetail => ({
    ...toJob(j),
    rows: (j.outcomes as ImportRowOutcome[] | null) ?? [],
  });

  return {
    async template(format: 'csv' | 'xlsx') {
      if (format === 'csv') return studentTemplateCsv();
      const [year, settings] = await Promise.all([
        resolveAcademicYear(ctx.db),
        getBootstrapSettings(ctx.db, ctx.config.SCHOOL_NAME),
      ]);
      const classes = year ? await listYearClasses(ctx.db, year.id) : [];
      return studentTemplateXlsx({
        schoolName: settings.school.name,
        yearLabel: year?.label ?? null,
        classes: classes.map((c) => ({ label: c.label, sections: c.sections.map((s) => s.name) })),
      });
    },

    /** Upload + dry run. Stores the parsed rows (for commit) and the preview; writes no students. */
    async create(body: z.output<typeof ImportCreateSchema>, meta: AuditRequestMeta) {
      await dataRepo.expireStale(ctx.db);
      const buf = Buffer.from(body.file, 'base64');
      const sheet = await parseSpreadsheet(body.fileName, buf);
      const { mapping, unknown, missing } = mapHeaders(sheet.headers);
      if (missing.length) {
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          `These required columns are missing: ${missing.join(', ')}. Start from the template.`,
        );
      }
      const rows: StoredRows = sheet.rows.map((r) => {
        const raw: RawRow = {};
        r.cells.forEach((cell, i) => {
          const key = mapping[i];
          if (key) raw[key] = cell;
        });
        return { row: r.row, raw };
      });
      const plan = await students.plan(rows, body.onDuplicate);
      const job = await dataRepo.create(ctx.db, {
        kind: 'import',
        entity: body.entity,
        status: 'validated',
        fileName: body.fileName.slice(0, 200),
        fileType: sheet.fileType,
        fileSha256: createHash('sha256').update(buf).digest('hex'),
        templateVersion: STUDENT_TEMPLATE_VERSION,
        onDuplicate: body.onDuplicate,
        rows,
        outcomes: plan.outcomes,
        issues: issuesOf(plan.outcomes),
        summary: summarise(plan.outcomes),
        ignoredColumns: unknown,
        requestedBy: meta.actorId,
        expiresAt: new Date(Date.now() + DRY_RUN_TTL_MS),
      });
      return detail(job);
    },

    async get(id: string) {
      await dataRepo.expireStale(ctx.db);
      return detail(await jobOrFail(id));
    },

    async list() {
      await dataRepo.expireStale(ctx.db);
      return { data: (await dataRepo.list(ctx.db, 'import')).map(toJob) };
    },

    /**
     * Commit. Idempotent: the same key returns the first result. Only one commit can run per job
     * (validated → committing is a conditional update). Row data is purged afterwards.
     */
    async commit(id: string, idempotencyKey: string, meta: AuditRequestMeta) {
      // Expired checks lose their row data right away (personal data isn't kept around).
      await dataRepo.expireStale(ctx.db);
      const earlier = await dataRepo.findByIdempotencyKey(ctx.db, idempotencyKey);
      if (earlier) {
        if (earlier.id !== id)
          throw errors.conflict('That commit key was used for another import.');
        return detail(earlier);
      }
      const job = await jobOrFail(id);
      if (job.status === 'committed') return detail(job);
      const claimed = await dataRepo.transition(ctx.db, id, 'validated', {
        status: 'committing',
        idempotencyKey,
      });
      if (!claimed) {
        throw errors.conflict(
          job.status === 'validated'
            ? 'This check expired. Upload the file again to re-check it.'
            : `This import is ${job.status}. Upload the file again to start over.`,
        );
      }
      try {
        const result = await students.commit(
          (job.rows as StoredRows | null) ?? [],
          job.onDuplicate as 'skip' | 'reject',
          meta,
          { jobId: id, fileSha256: job.fileSha256, templateVersion: job.templateVersion },
        );
        const done = await dataRepo.update(ctx.db, id, {
          status: 'committed',
          committedAt: new Date(),
          result: { created: result.created, skipped: result.skipped },
          summary: summarise(result.outcomes),
          issues: issuesOf(result.outcomes),
          rows: DbNull,
          outcomes: DbNull,
        });
        return detail(done);
      } catch (e) {
        await dataRepo.update(ctx.db, id, { status: 'failed', rows: DbNull, outcomes: DbNull });
        throw e;
      }
    },

    async cancel(id: string) {
      const job = await jobOrFail(id);
      const ok = await dataRepo.transition(ctx.db, id, 'validated', {
        status: 'cancelled',
        rows: DbNull,
        outcomes: DbNull,
      });
      if (!ok && job.status !== 'cancelled')
        throw errors.conflict(`This import is already ${job.status}.`);
      return detail(await jobOrFail(id));
    },

    /** Row, column and problem — never the cell values. */
    async errorsCsv(id: string) {
      const job = await jobOrFail(id);
      const issues = job.issues as ImportIssue[];
      const lines = [
        ['Row', 'Column', 'Problem'].join(','),
        ...issues.map((i) => [csvCell(i.row), csvCell(i.column), csvCell(i.message)].join(',')),
      ];
      return {
        fileName: `import-errors-${job.fileName.replace(/\.[^.]+$/, '')}.csv`,
        body: `\uFEFF${lines.join('\r\n')}\r\n`,
      };
    },
  };
}
