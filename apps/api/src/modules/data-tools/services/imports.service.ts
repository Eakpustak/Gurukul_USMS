import { createHash } from 'node:crypto';
import {
  mapHeaders,
  IMPORT_ENTITY_LABEL,
  type ImportEntity,
  type ImportCreateSchema,
  type ImportIssue,
  type ImportJob,
  type ImportJobDetail,
  type ImportRowOutcome,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { DbNull } from '../../../platform/db/index.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import type { ImportHandler, RawRow, StoredRows } from '../../../platform/imports.js';
import { dataRepo } from '../repo/data.repo.js';
import { parseSpreadsheet } from './file-parse.js';
import { templateCsv, templateXlsx } from './templates.js';

const DRY_RUN_TTL_MS = 24 * 60 * 60 * 1000;

type JobRow = NonNullable<Awaited<ReturnType<typeof dataRepo.find>>>;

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
  /** The entity's handler, if its module is on and the caller may import it. */
  const handlerFor = (
    entity: ImportEntity,
    who?: Principal,
    { writes = true } = {},
  ): ImportHandler => {
    const h = ctx.imports.get(entity);
    if (!h || !ctx.registry.isEnabled(h.moduleKey)) {
      throw new AppError('MODULE_DISABLED', 403, `${IMPORT_ENTITY_LABEL[entity]} is switched off.`);
    }
    // The records belong to the entity's module, which may be view only when data-tools isn't.
    if (writes && ctx.billing.isReadOnly(h.moduleKey))
      throw errors.moduleReadOnly(h.moduleKey, ctx.registry.get(h.moduleKey)?.name);
    if (who && !who.permissions.has(h.permission)) throw errors.forbidden(h.permission);
    return h;
  };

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
    async template(entity: ImportEntity, format: 'csv' | 'xlsx', who: Principal) {
      const h = handlerFor(entity, who, { writes: false });
      if (format === 'csv') return templateCsv(h.columns);
      const label = IMPORT_ENTITY_LABEL[entity];
      return templateXlsx({
        sheetName: label,
        title: `${label} import`,
        version: h.templateVersion,
        columns: h.columns,
        matchedBy: h.columns.find((c) => c.required)?.header ?? 'code',
        extra: h.readMe ? await h.readMe() : [],
      });
    },

    /** Upload + dry run. Stores the parsed rows (for commit) and the preview; writes no students. */
    async create(
      body: z.output<typeof ImportCreateSchema>,
      meta: AuditRequestMeta,
      who: Principal,
    ) {
      const h = handlerFor(body.entity, who);
      await dataRepo.expireStale(ctx.db);
      const buf = Buffer.from(body.file, 'base64');
      const sheet = await parseSpreadsheet(body.fileName, buf);
      const { mapping, unknown, missing } = mapHeaders(sheet.headers, h.columns);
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
      const plan = await h.plan(rows, body.onDuplicate);
      const job = await dataRepo.create(ctx.db, {
        kind: 'import',
        entity: body.entity,
        status: 'validated',
        fileName: body.fileName.slice(0, 200),
        fileType: sheet.fileType,
        fileSha256: createHash('sha256').update(buf).digest('hex'),
        templateVersion: h.templateVersion,
        onDuplicate: body.onDuplicate,
        rows,
        outcomes: plan.outcomes,
        issues: issuesOf(plan.outcomes),
        summary: summarise(plan.outcomes),
        ignoredColumns: unknown,
        requestedBy: meta.actorId,
        expiresAt: new Date(Date.now() + DRY_RUN_TTL_MS),
      });
      // The uploaded rows (personal data) now sit in data_jobs until commit/cancel/expiry: record who.
      await ctx.audit.record(ctx.db, meta, {
        action: 'data-tools.import.check',
        entity: 'data_job',
        entityId: job.id,
        after: { entity: body.entity, fileSha256: job.fileSha256, ...summarise(plan.outcomes) },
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
    async commit(id: string, idempotencyKey: string, meta: AuditRequestMeta, who: Principal) {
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
      const h = handlerFor(job.entity as ImportEntity, who);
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
        const result = await h.commit(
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

    async cancel(id: string, meta: AuditRequestMeta) {
      const job = await jobOrFail(id);
      const ok = await dataRepo.transition(ctx.db, id, 'validated', {
        status: 'cancelled',
        rows: DbNull,
        outcomes: DbNull,
      });
      if (!ok && job.status !== 'cancelled')
        throw errors.conflict(`This import is already ${job.status}.`);
      if (ok) {
        await ctx.audit.record(ctx.db, meta, {
          action: 'data-tools.import.cancel',
          entity: 'data_job',
          entityId: id,
          after: { entity: job.entity },
        });
      }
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
