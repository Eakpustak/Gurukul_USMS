import { todayIst } from '@usms/shared';
import type { PlatformContext, Tx } from '../../../platform/context.js';
import { academicYearOn } from '../../core-settings/index.js';
import { studentYears } from '../../students/index.js';
import { adjustmentsRepo } from '../repo/adjustments.repo.js';
import { paymentsRepo } from '../repo/payments.repo.js';
import { settle } from './settle.js';

export interface RaiseChargeInput {
  studentId: string;
  /** Shown on the dues and the receipt, e.g. "Library late fine". */
  name: string;
  amountPaise: number;
  /** Due date (ISO); today when left out. */
  dueOn?: string;
  /** Ledger line, e.g. "Library late fine: Godan (1045), 6 days late". */
  description: string;
  actorId: string | null;
}

/**
 * A one-off charge another module raises under its own rules (e.g. library fines and lost books,
 * library-books.md §13 (2)–(3)): straight onto the student's ledger as a `charge` due, never
 * fined, in the year the student is in today (else their latest year). Credit pays it at once.
 * Call inside the caller's transaction. Null when the student has never been in a class.
 */
export async function raiseCharge(
  ctx: PlatformContext,
  tx: Tx,
  c: RaiseChargeInput,
): Promise<{ dueId: string; yearId: string } | null> {
  if (!Number.isSafeInteger(c.amountPaise) || c.amountPaise <= 0)
    throw new Error('raiseCharge: amount must be positive paise');
  const today = todayIst();
  const [now, years] = await Promise.all([
    academicYearOn(ctx.db, today),
    studentYears(ctx.db, c.studentId),
  ]);
  const place = years?.years.find((y) => y.yearId === now?.id) ?? years?.years[0];
  if (!place) return null;
  await paymentsRepo.lockStudent(tx, c.studentId);
  const due = await adjustmentsRepo.addCharge(tx, {
    studentId: c.studentId,
    yearId: place.yearId,
    name: c.name,
    dueOn: new Date(`${c.dueOn ?? today}T00:00:00Z`),
    classLabel: `${place.classLabel} ${place.sectionName}`,
    amountPaise: c.amountPaise,
    raisedBy: c.actorId,
    description: c.description,
    actorId: c.actorId,
  });
  await settle(ctx, tx, c.studentId, place.yearId, c.actorId);
  return { dueId: due.id, yearId: place.yearId };
}
