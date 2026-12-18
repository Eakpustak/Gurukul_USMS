// Public API of staff — the ONLY file other modules may import (MODULES.md §5).
import { fullName } from '@usms/shared';
import type { Tx } from '../../platform/context.js';
import type { Db } from '../../platform/db/index.js';
import { errors } from '../../platform/errors/index.js';
import { staffRepo } from './repo/staff.repo.js';

type Q = Db | Tx;

/** Active staff by name: who can be put on a timetable. */
export async function listActiveStaff(db: Q) {
  const rows = await staffRepo.activeStaff(db);
  return rows.map((r) => ({ id: r.id, name: fullName(r), designation: r.designation }));
}

const card = (r: { id: string; designation: string } & Parameters<typeof fullName>[0]) => ({
  id: r.id,
  name: fullName(r),
  designation: r.designation,
});

/** A staff member (current or former) by id, or null. */
export async function getStaffCard(db: Q, staffId: string) {
  const r = await staffRepo.nameCard(db, { id: staffId });
  return r ? card(r) : null;
}

/** The active staff record a login belongs to, or null (not staff, or left). */
export async function staffOfUser(db: Q, userId: string) {
  const r = await staffRepo.nameCard(db, { userId, status: 'active' });
  return r ? card(r) : null;
}

/** The login of each of these staff members (those with app access). */
export async function staffUserIds(db: Q, staffIds: string[]) {
  if (!staffIds.length) return new Map<string, string>();
  const rows = await staffRepo.userIds(db, staffIds);
  return new Map(rows.filter((r) => r.userId).map((r) => [r.id, r.userId!]));
}

/** The subject teacher of each section + subject pair of these sections. */
export async function subjectTeachersOf(db: Q, sectionIds: string[]) {
  if (!sectionIds.length) return [];
  const rows = await staffRepo.subjectTeachersOfSections(db, sectionIds);
  return rows.map((r) => ({
    sectionId: r.sectionId,
    subjectId: r.subjectId!,
    staffId: r.staff.id,
    name: fullName(r.staff),
  }));
}

/**
 * Makes `staffId` the subject teacher of a section + subject that has none (Staff keeps one per
 * pair). The caller checks the section takes the subject and audits.
 */
export async function addSubjectTeacher(
  tx: Tx,
  p: { staffId: string; sectionId: string; subjectId: string; actorId: string | null },
) {
  const [taken] = await staffRepo
    .subjectTeachersOfSections(tx, [p.sectionId])
    .then((rows) => rows.filter((r) => r.subjectId === p.subjectId));
  if (taken) throw errors.conflict(`That subject already has a teacher: ${fullName(taken.staff)}.`);
  await staffRepo.addSubjectTeacher(tx, {
    staffId: p.staffId,
    sectionId: p.sectionId,
    subjectId: p.subjectId,
    createdBy: p.actorId,
  });
}

export interface StaffCard {
  id: string;
  name: string;
  designation: string;
  employeeCode: string;
  active: boolean;
}
const fullCard = (r: Awaited<ReturnType<typeof staffRepo.cards>>[number]): StaffCard => ({
  id: r.id,
  name: fullName(r),
  designation: r.designation,
  employeeCode: r.employeeCode,
  active: r.status === 'active',
});

/** Up to `take` active staff matching a name or employee code (e.g. library borrowers). */
export async function findActiveStaff(db: Q, q: string, take = 10): Promise<StaffCard[]> {
  if (!q.trim()) return [];
  return (await staffRepo.findActive(db, q.trim(), take)).map(fullCard);
}

/** Name cards of these staff members (current or former), by id. */
export async function staffCards(db: Q, ids: string[]): Promise<Map<string, StaffCard>> {
  if (!ids.length) return new Map();
  return new Map((await staffRepo.cards(db, [...new Set(ids)])).map((r) => [r.id, fullCard(r)]));
}

/** Everyone on the register, current staff first, then those who left (service book). */
export async function allStaffCards(db: Q): Promise<StaffCard[]> {
  return (await staffRepo.allCards(db)).map(fullCard);
}

/** A staff member's card with joining, leaving and qualification (service book); by id or login. */
export async function staffServiceFacts(db: Q, by: { id: string } | { userId: string }) {
  const r = await staffRepo.serviceFacts(db, by);
  if (!r) return null;
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  return {
    ...fullCard(r),
    joinedOn: day(r.joinedOn)!,
    leftOn: day(r.leftOn),
    qualification: r.qualification,
  };
}
