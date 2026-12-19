import {
  EXAMS_FLAGS,
  EXAMS_PERMISSIONS,
  todayIst,
  type ChildHallTickets,
  type HallTicketSettings,
  type HallTicketSettingsPutSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { tenant } from '../../../platform/tenant.js';
import { getSectionPlacement } from '../../academics/index.js';
import { getAcademicYear, getSchoolContact } from '../../core-settings/index.js';
import { isGuardianOf, placements, sectionRoster, studentPhotos } from '../../students/index.js';
import { renderHallTickets, type HallTicket } from '../pdf/hall-ticket.js';
import { examsRepo } from '../repo/exams.repo.js';
import { reportCardsRepo } from '../repo/reportcards.repo.js';
import { embeddable } from './reportcards.service.js';

type SettingsPut = z.output<typeof HallTicketSettingsPutSchema>;
const P = EXAMS_PERMISSIONS;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Hall tickets (exams slice 9, exams.md §13 (21)–(24)): a ticket per student for an exam whose
 * date sheet has papers for their class. It shows the student's photo (or a box to paste one),
 * the school's instructions and the principal's signature as chosen for report cards. Staff with
 * `exams:hallticket:print` (own-class = their sections) print a section or one student; parents
 * download their child's for exams not over yet (flag `exams.parent_hall_tickets`). No holds.
 */
export function hallTicketsService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('exams.changed', { id: null });

  async function image(id: string | null | undefined) {
    if (!id) return null;
    const f = await ctx.files.read(id);
    return f && embeddable(f.data) ? f.data : null;
  }

  /** The exam's paper dates for a class (sorted), or 409 when its date sheet has none. */
  async function paperDates(examId: string, classId: string) {
    return (await examsRepo.papers(ctx.db, [examId], classId)).map((p) => iso(p.date)).sort();
  }

  async function tickets(examId: string, sectionId: string, studentId?: string) {
    const [exam, place] = await Promise.all([
      examsRepo.find(ctx.db, examId),
      getSectionPlacement(ctx.db, sectionId),
    ]);
    if (!exam) throw errors.notFound('Exam');
    if (!place || place.yearId !== exam.academicYearId) throw errors.notFound('Section');
    const dates = await paperDates(examId, place.classId);
    if (!dates.length)
      throw errors.conflict(
        `${exam.name} has no papers for ${place.classLabel} yet. Set its date sheet first.`,
      );
    const roster = (await sectionRoster(ctx.db, sectionId)).filter(
      (r) => !studentId || r.studentId === studentId,
    );
    if (studentId && !roster.length) throw errors.notFound('Student');
    const s = await reportCardsRepo.settings(ctx.db);
    const signatureMode = (s?.cardSignature ?? 'lines') as 'lines' | 'image';
    const [school, year, logo, signature, photoIds] = await Promise.all([
      getSchoolContact(ctx.db, ctx.config.SCHOOL_NAME),
      getAcademicYear(ctx.db, exam.academicYearId),
      image(s?.logoFileId),
      signatureMode === 'image' ? image(s?.signatureFileId) : Promise.resolve(null),
      studentPhotos(
        ctx.db,
        roster.map((r) => r.studentId),
      ),
    ]);
    const today = todayIst();
    const list: HallTicket[] = [];
    for (const r of roster)
      list.push({
        school,
        logo,
        examName: exam.name,
        yearLabel: year?.label ?? '',
        firstPaperOn: dates[0]!,
        lastPaperOn: dates.at(-1)!,
        classLabel: place.classLabel,
        sectionName: place.sectionName,
        student: { name: r.name, admissionNo: r.admissionNo, rollNo: r.rollNo },
        photo: await image(photoIds.get(r.studentId)),
        instructions: s?.ticketInstructions ?? null,
        signature: signatureMode,
        signatureImage: signature,
        issuedOn: today,
      });
    return { list, exam, place };
  }

  const fileName = (base: string) =>
    `${base} hall ticket`
      .replace(/[^A-Za-z0-9 _-]+/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 80) + '.pdf';

  async function parentGuard(who: Principal, studentId: string) {
    if (!ctx.registry.flag(EXAMS_FLAGS.parentHallTickets))
      throw new AppError('FORBIDDEN', 403, "The school hasn't shared hall tickets in the app yet.");
    if (!(await isGuardianOf(ctx.db, who.userId, studentId))) throw errors.notFound('Student');
    const place = (await placements(ctx.db, [studentId])).get(studentId);
    if (!place?.sectionId || !place.yearId) throw errors.notFound('Student');
    return place as typeof place & { sectionId: string; yearId: string };
  }

  return {
    async settings(who: Principal): Promise<HallTicketSettings> {
      const s = await reportCardsRepo.settings(ctx.db);
      return {
        instructions: s?.ticketInstructions ?? null,
        canManage: scopeFor(who, P.examManage) !== null,
      };
    },

    async putSettings(who: Principal, body: SettingsPut, meta: AuditRequestMeta) {
      const before = (await reportCardsRepo.settings(ctx.db))?.ticketInstructions ?? null;
      await ctx.db.$transaction(async (tx) => {
        await reportCardsRepo.saveTicketInstructions(
          tx,
          tenant.requireSchoolId(),
          body.instructions,
          meta.actorId,
        );
        await ctx.audit.record(tx, meta, {
          action: 'exams.hallticket.settings',
          entity: 'exam_settings',
          entityId: null,
          before: { instructions: before },
          after: body,
        });
      });
      changed();
      return this.settings(who);
    },

    /** Staff: a section's tickets (or one student's) for an exam, as a PDF. */
    async staffPdf(who: Principal, examId: string, sectionId: string, studentId?: string) {
      const place = await getSectionPlacement(ctx.db, sectionId);
      if (!place) throw errors.notFound('Section');
      const scope = scopeFor(who, P.hallTicketPrint);
      const ok =
        scope === 'all' ||
        (scope === 'own-class' &&
          (await ctx.scopes.classSections(who.userId, place.yearId)).includes(sectionId));
      if (!ok) throw errors.forbidden(P.hallTicketPrint);
      const { list, exam } = await tickets(examId, sectionId, studentId);
      if (!list.length) throw errors.conflict('This section has no students.');
      return {
        pdf: await renderHallTickets(list),
        fileName: fileName(
          studentId
            ? `${list[0]!.student.name} ${exam.name}`
            : `${place.classLabel}-${place.sectionName} ${exam.name}`,
        ),
      };
    },

    /** Parents: the child's exams with a ticket (papers for their class, not over yet). */
    async childList(who: Principal, studentId: string): Promise<ChildHallTickets> {
      const place = await parentGuard(who, studentId);
      const sec = await getSectionPlacement(ctx.db, place.sectionId);
      if (!sec) return { data: [] };
      const exams = (await examsRepo.listForYear(ctx.db, place.yearId)).filter(
        (e) => e.publishedAt,
      );
      if (!exams.length) return { data: [] };
      const papers = await examsRepo.papers(
        ctx.db,
        exams.map((e) => e.id),
        sec.classId,
      );
      const today = todayIst();
      const data: ChildHallTickets['data'] = [];
      for (const e of exams) {
        const dates = papers
          .filter((p) => p.examId === e.id)
          .map((p) => iso(p.date))
          .sort();
        if (dates.length && dates.at(-1)! >= today)
          data.push({
            examId: e.id,
            name: e.name,
            firstPaperOn: dates[0]!,
            lastPaperOn: dates.at(-1)!,
          });
      }
      return { data };
    },

    /** Parents: the child's ticket for an exam not over yet. */
    async childPdf(who: Principal, studentId: string, examId: string) {
      const place = await parentGuard(who, studentId);
      const open = (await this.childList(who, studentId)).data.some((x) => x.examId === examId);
      if (!open) throw errors.notFound('Hall ticket');
      const { list, exam } = await tickets(examId, place.sectionId, studentId);
      return {
        pdf: await renderHallTickets(list),
        fileName: fileName(`${list[0]!.student.name} ${exam.name}`),
      };
    },
  };
}
