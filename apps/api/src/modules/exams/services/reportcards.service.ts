import {
  EXAMS_FLAGS,
  EXAMS_PERMISSIONS,
  sectionRanks,
  todayIst,
  type ReportCardSettings,
  type ReportCardSettingsPutSchema,
  type ResultRemarks,
  type ResultRemarksPutSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { tenant } from '../../../platform/tenant.js';
import { attendanceTotals } from '../../attendance/index.js';
import { getAcademicYear, getSchoolContact } from '../../core-settings/index.js';
import { isGuardianOf, placements } from '../../students/index.js';
import { renderReportCards, type ReportCard } from '../pdf/report-card.js';
import { reportCardsRepo } from '../repo/reportcards.repo.js';
import { coschService } from './cosch.service.js';
import { resultsService } from './results.service.js';

type SettingsPut = z.output<typeof ReportCardSettingsPutSchema>;
type RemarksPut = z.output<typeof ResultRemarksPutSchema>;
type Image = 'logo' | 'signature';

const P = EXAMS_PERMISSIONS;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** PDFs embed PNG and JPG only. */
const embeddable = (b: Buffer) =>
  (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || b.subarray(0, 8).equals(PNG);

/**
 * Report cards (exams slice 7, exams.md §13 (14)–(17), ADR-024): the school chooses what its
 * card shows (attendance, class teacher remarks, rank in section; signature lines or the
 * principal's uploaded signature; logo). Cards are PDFs of a **published** class only: staff
 * with `exams:reportcard:print` (own-class = their sections) print one student or a whole
 * section; parents download their child's (flag `exams.parent_results`). Class teachers write
 * remarks while the class isn't published.
 */
export function reportCardsService(ctx: PlatformContext) {
  const results = resultsService(ctx);
  const cosch = coschService(ctx);
  const changed = () => ctx.sse.broadcast('exams.changed', { id: null });

  async function own(who: Principal, perm: string, yearId: string) {
    const scope = scopeFor(who, perm);
    if (!scope) return null;
    return scope === 'own-class'
      ? new Set(await ctx.scopes.classSections(who.userId, yearId))
      : 'all';
  }

  async function config() {
    const s = await reportCardsRepo.settings(ctx.db);
    return {
      showAttendance: s?.cardAttendance ?? true,
      showRemarks: s?.cardRemarks ?? true,
      showRank: s?.cardRank ?? false,
      signature: (s?.cardSignature ?? 'lines') as 'lines' | 'image',
      logoFileId: s?.logoFileId ?? null,
      signatureFileId: s?.signatureFileId ?? null,
    };
  }

  async function imageBytes(id: string | null) {
    if (!id) return null;
    const f = await ctx.files.read(id);
    return f && embeddable(f.data) ? f.data : null;
  }

  /** The cards of a section (all, or one student), as data. */
  async function cards(resultId: string, sectionId: string, studentId?: string) {
    const s = await results.forSection(resultId, sectionId);
    if (!s.published)
      throw errors.conflict(
        `${s.result.name} isn't published for Class ${s.section.classLabel}. Publish it first.`,
      );
    const rows = studentId ? s.rows.filter((r) => r.studentId === studentId) : s.rows;
    if (studentId && !rows.length) throw errors.notFound('Student');
    const cfg = await config();
    const [school, year, logo, signature, remarks, coschOf] = await Promise.all([
      getSchoolContact(ctx.db, ctx.config.SCHOOL_NAME),
      getAcademicYear(ctx.db, s.yearId),
      imageBytes(cfg.logoFileId),
      cfg.signature === 'image' ? imageBytes(cfg.signatureFileId) : Promise.resolve(null),
      cfg.showRemarks
        ? reportCardsRepo.remarks(
            ctx.db,
            resultId,
            rows.map((r) => r.studentId),
          )
        : Promise.resolve([]),
      cosch.forCards(
        resultId,
        s.section.className,
        rows.map((r) => r.studentId),
      ),
    ]);
    const today = todayIst();
    const from = year?.startDate ?? today;
    const to = [s.lastPaperOn ?? today, today].sort()[0]!;
    const attendance =
      cfg.showAttendance && from <= to
        ? await attendanceTotals(
            ctx.db,
            rows.map((r) => r.studentId),
            from,
            to,
          )
        : null;
    const ranks = cfg.showRank ? sectionRanks(s.rows) : null;
    const remarkBy = new Map(remarks.map((r) => [r.studentId, r.remark]));
    return rows.map((r): ReportCard => ({
      school,
      logo,
      resultName: s.result.name,
      yearLabel: year?.label ?? '',
      classLabel: s.section.classLabel,
      sectionName: s.section.sectionName,
      student: { name: r.name, admissionNo: r.admissionNo, rollNo: r.rollNo },
      singleExam: s.singleExam,
      subjects: s.subjects,
      cells: r.cells,
      percent: r.percent,
      grade: r.grade,
      outcome: r.outcome,
      failedSubjects: r.failedSubjects,
      scaleName: s.scale?.name ?? null,
      cosch: coschOf ? coschOf(r.studentId) : null,
      rank:
        ranks && ranks.has(r.studentId) ? { rank: ranks.get(r.studentId)!, of: ranks.size } : null,
      attendance: attendance ? { ...attendance.get(r.studentId)!, to } : null,
      ...(cfg.showRemarks ? { remark: remarkBy.get(r.studentId) ?? null } : {}),
      signature: cfg.signature,
      signatureImage: signature,
      issuedOn: today,
    }));
  }

  const fileName = (c: ReportCard, many: boolean) =>
    `${many ? `${c.classLabel}-${c.sectionName}` : c.student.name} ${c.resultName}`
      .replace(/[^A-Za-z0-9 _-]+/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 80) + '.pdf';

  return {
    async settings(who: Principal): Promise<ReportCardSettings> {
      const c = await config();
      return {
        showAttendance: c.showAttendance,
        showRemarks: c.showRemarks,
        showRank: c.showRank,
        signature: c.signature,
        logoUrl: c.logoFileId ? ctx.files.link(c.logoFileId) : null,
        signatureUrl: c.signatureFileId ? ctx.files.link(c.signatureFileId) : null,
        canManage: scopeFor(who, P.reportCardManage) !== null,
      };
    },

    async putSettings(who: Principal, body: SettingsPut, meta: AuditRequestMeta) {
      const before = await config();
      if (body.signature === 'image' && !before.signatureFileId)
        throw errors.conflict('Upload the principal’s signature first.');
      await ctx.db.$transaction(async (tx) => {
        await reportCardsRepo.saveSettings(tx, tenant.requireSchoolId(), {
          cardAttendance: body.showAttendance,
          cardRemarks: body.showRemarks,
          cardRank: body.showRank,
          cardSignature: body.signature,
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'exams.reportcard.settings',
          entity: 'exam_settings',
          entityId: null,
          before: {
            showAttendance: before.showAttendance,
            showRemarks: before.showRemarks,
            showRank: before.showRank,
            signature: before.signature,
          },
          after: body,
        });
      });
      changed();
      return this.settings(who);
    },

    /** The school logo or the principal's signature (PNG / JPG). */
    async setImage(
      who: Principal,
      image: Image,
      body: { fileName: string; file: string },
      meta: AuditRequestMeta,
    ) {
      const data = Buffer.from(body.file, 'base64');
      if (data.length && !embeddable(data))
        throw new AppError('VALIDATION_ERROR', 400, 'Use a PNG or JPG image.', {
          errors: [{ path: 'file', message: 'Use a PNG or JPG image.' }],
        });
      const before = await config();
      const schoolId = tenant.requireSchoolId();
      await ctx.db.$transaction(async (tx) => {
        const row = await reportCardsRepo.ensureSettings(tx, schoolId);
        const file = await ctx.files.store(tx, {
          data,
          fileName: body.fileName,
          kind: 'image',
          ownerType: 'exam_settings',
          ownerId: row.id,
          actorId: meta.actorId,
        });
        const old = image === 'logo' ? before.logoFileId : before.signatureFileId;
        if (old) await ctx.files.remove(tx, old);
        await reportCardsRepo.setImage(tx, schoolId, image, file.id, meta.actorId);
        await ctx.audit.record(tx, meta, {
          action: `exams.reportcard.${image}.set`,
          entity: 'exam_settings',
          entityId: row.id,
          after: { fileId: file.id, size: file.size },
        });
      });
      changed();
      return this.settings(who);
    },

    async removeImage(who: Principal, image: Image, meta: AuditRequestMeta) {
      const c = await config();
      const id = image === 'logo' ? c.logoFileId : c.signatureFileId;
      if (image === 'signature' && c.signature === 'image')
        throw errors.conflict('Cards print this signature. Switch to signature lines first.');
      if (id) {
        const schoolId = tenant.requireSchoolId();
        await ctx.db.$transaction(async (tx) => {
          await ctx.files.remove(tx, id);
          await reportCardsRepo.setImage(tx, schoolId, image, null, meta.actorId);
          await ctx.audit.record(tx, meta, {
            action: `exams.reportcard.${image}.remove`,
            entity: 'exam_settings',
            entityId: null,
          });
        });
        changed();
      }
      return this.settings(who);
    },

    /** Remarks of a section for a result: who may print or write them. */
    async remarks(who: Principal, resultId: string, sectionId: string): Promise<ResultRemarks> {
      const s = await results.forSection(resultId, sectionId);
      const write = await own(who, P.remarksWrite, s.yearId);
      const print = await own(who, P.reportCardPrint, s.yearId);
      const can = (x: Set<string> | 'all' | null) => x === 'all' || Boolean(x?.has(sectionId));
      if (!can(write) && !can(print)) throw errors.forbidden(P.remarksWrite);
      const cfg = await config();
      const rows = await reportCardsRepo.remarks(
        ctx.db,
        resultId,
        s.rows.map((r) => r.studentId),
      );
      const by = new Map(rows.map((r) => [r.studentId, r.remark]));
      return {
        section: {
          id: sectionId,
          classLabel: s.section.classLabel,
          sectionName: s.section.sectionName,
        },
        canWrite: can(write) && !s.published,
        shown: cfg.showRemarks,
        rows: s.rows.map((r) => ({
          studentId: r.studentId,
          name: r.name,
          rollNo: r.rollNo,
          remark: by.get(r.studentId) ?? null,
        })),
      };
    },

    async putRemarks(
      who: Principal,
      resultId: string,
      sectionId: string,
      body: RemarksPut,
      meta: AuditRequestMeta,
    ) {
      const s = await results.forSection(resultId, sectionId);
      const write = await own(who, P.remarksWrite, s.yearId);
      if (!(write === 'all' || write?.has(sectionId))) throw errors.forbidden(P.remarksWrite);
      if (s.published)
        throw errors.conflict(
          `${s.result.name} is published for Class ${s.section.classLabel}. Unpublish it to change remarks.`,
        );
      const inSection = new Set(s.rows.map((r) => r.studentId));
      const bad = body.remarks.findIndex((r) => !inSection.has(r.studentId));
      if (bad >= 0)
        throw new AppError('VALIDATION_ERROR', 400, 'A student is not in this section.', {
          errors: [{ path: `remarks.${bad}.studentId`, message: 'Not in this section' }],
        });
      let written = 0;
      let cleared = 0;
      await ctx.db.$transaction(async (tx) => {
        for (const r of body.remarks) {
          if (r.remark) {
            await reportCardsRepo.saveRemark(tx, resultId, r.studentId, r.remark, meta.actorId);
            written++;
          } else if (await reportCardsRepo.clearRemark(tx, resultId, r.studentId)) cleared++;
        }
        // The remarks' text stays out of the audit log; who changed how many is enough.
        await ctx.audit.record(tx, meta, {
          action: 'exams.remarks.update',
          entity: 'exam_result',
          entityId: resultId,
          after: { sectionId, written, cleared },
        });
      });
      changed();
      return this.remarks(who, resultId, sectionId);
    },

    /** Staff: one student's card or the section's cards, as a PDF. */
    async staffPdf(who: Principal, resultId: string, sectionId: string, studentId?: string) {
      const s = await results.forSection(resultId, sectionId);
      const print = await own(who, P.reportCardPrint, s.yearId);
      if (!(print === 'all' || print?.has(sectionId))) throw errors.forbidden(P.reportCardPrint);
      const list = await cards(resultId, sectionId, studentId);
      if (!list.length) throw errors.conflict('This section has no students.');
      return { pdf: await renderReportCards(list), fileName: fileName(list[0]!, !studentId) };
    },

    /** Parents: their child's card for a published result. */
    async childPdf(who: Principal, studentId: string, resultId: string) {
      if (!ctx.registry.flag(EXAMS_FLAGS.parentResults))
        throw new AppError('FORBIDDEN', 403, "The school hasn't shared results in the app yet.");
      if (!(await isGuardianOf(ctx.db, who.userId, studentId))) throw errors.notFound('Student');
      const place = (await placements(ctx.db, [studentId])).get(studentId);
      if (!place?.sectionId) throw errors.notFound('Student');
      let list: ReportCard[];
      try {
        list = await cards(resultId, place.sectionId, studentId);
      } catch (e) {
        // Not published (or another year's result): nothing to show a parent.
        if (e instanceof AppError && (e.status === 409 || e.status === 404))
          throw errors.notFound('Report card');
        throw e;
      }
      return { pdf: await renderReportCards(list), fileName: fileName(list[0]!, false) };
    },
  };
}
