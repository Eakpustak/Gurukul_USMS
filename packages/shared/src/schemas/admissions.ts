import { z } from 'zod';
import {
  AdmissionNoSchema,
  GENDERS,
  IndianMobileSchema,
  RELATIONS,
  opt,
  personName,
  todayIst,
} from './students.js';

/** Admissions (docs/modules/admissions.md). */
export const ADMISSIONS_PERMISSIONS = {
  /** See the admissions register (principal, office). */
  read: 'admissions:application:read',
  /** Record enquiries and applications, edit them and move them between stages. */
  write: 'admissions:application:write',
  /** Set seats and the test stage per class, and offer beyond the seats (principal). */
  seats: 'admissions:seats:manage',
} as const;

/** Stages an application goes through (admissions.md §13 (2), (5), (12)). */
export const ADMISSION_STAGES = [
  'enquiry',
  'applied',
  'test',
  'offered',
  'admitted',
  'waitlisted',
  'rejected',
  'withdrawn',
] as const;
export type AdmissionStage = (typeof ADMISSION_STAGES)[number];
export const ADMISSION_STAGE_LABEL: Record<AdmissionStage, string> = {
  enquiry: 'Enquiry',
  applied: 'Applied',
  test: 'Test / interview',
  offered: 'Offered',
  admitted: 'Admitted',
  waitlisted: 'Waitlisted',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

/** Where each stage can move to (admissions.md §13 (5)). */
export const ADMISSION_MOVES: Record<AdmissionStage, readonly AdmissionStage[]> = {
  enquiry: ['applied', 'rejected', 'withdrawn'],
  applied: ['test', 'offered', 'waitlisted', 'rejected', 'withdrawn'],
  test: ['offered', 'waitlisted', 'rejected', 'withdrawn'],
  waitlisted: ['offered', 'rejected', 'withdrawn'],
  offered: ['waitlisted', 'withdrawn'],
  /** Final: reached only by admitting (making the student), never by a move. */
  admitted: [],
  rejected: ['applied'],
  withdrawn: ['applied'],
};
export const canMove = (from: AdmissionStage, to: AdmissionStage) =>
  ADMISSION_MOVES[from].includes(to);
/** Moves from a stage for a class; Test / interview only where the class has it (§13 (2)). */
export const movesFor = (from: AdmissionStage, test: boolean) =>
  ADMISSION_MOVES[from].filter((s) => s !== 'test' || test);

export const ADMISSION_SOURCES = ['walk_in', 'phone', 'online'] as const;
export type AdmissionSource = (typeof ADMISSION_SOURCES)[number];
export const ADMISSION_SOURCE_LABEL: Record<AdmissionSource, string> = {
  walk_in: 'Walk-in',
  phone: 'Phone call',
  online: 'Online form',
};

/** A-0001: the application's number within its year. */
export const applicationNo = (seq: number) => `A-${String(seq).padStart(4, '0')}`;

const Note = z.string().trim().max(500, 'Up to 500 characters');

const applicationFields = {
  classId: z.uuid({ error: 'Choose the class' }),
  firstName: personName,
  lastName: opt(personName),
  dob: opt(z.iso.date().refine((d) => d <= todayIst(), 'Date of birth is in the future')),
  gender: opt(z.enum(GENDERS)),
  previousSchool: opt(z.string().trim().max(120, 'Up to 120 characters')),
  guardianName: personName,
  guardianRelation: z.enum(RELATIONS),
  guardianPhone: IndianMobileSchema,
  guardianEmail: opt(z.email('Enter an email')),
  note: opt(Note),
};

export const ApplicationCreateSchema = z.object({
  yearId: z.uuid(),
  ...applicationFields,
  guardianRelation: z.enum(RELATIONS).default('mother'),
  /** The office enters walk-ins and calls; online comes from the public form (slice 4). */
  source: z.enum(['walk_in', 'phone']).default('walk_in'),
  stage: z.enum(['enquiry', 'applied']).default('enquiry'),
});
export type ApplicationCreate = z.input<typeof ApplicationCreateSchema>;

export const ApplicationUpdateSchema = z
  .object(applicationFields)
  .partial()
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to change');
export type ApplicationUpdate = z.input<typeof ApplicationUpdateSchema>;

export const ApplicationMoveSchema = z.object({
  stage: z.enum(ADMISSION_STAGES),
  note: opt(Note),
  /** Offer although the class's seats are taken: principal only (§13 (3), (8)). */
  beyondSeats: z.boolean().default(false),
});
export type ApplicationMove = z.input<typeof ApplicationMoveSchema>;

export const ApplicationIdParamsSchema = z.object({ id: z.uuid() });
export const ApplicationListQuerySchema = z.object({
  yearId: z.uuid(),
  stage: z.enum(ADMISSION_STAGES).optional(),
  classId: z.uuid().optional(),
  q: z.string().trim().max(60).optional(),
});

export const ApplicationSchema = z.object({
  id: z.uuid(),
  number: z.string(),
  yearId: z.uuid(),
  classId: z.uuid(),
  classLabel: z.string(),
  stage: z.enum(ADMISSION_STAGES),
  source: z.enum(ADMISSION_SOURCES),
  firstName: z.string(),
  lastName: z.string().nullable(),
  dob: z.string().nullable(),
  gender: z.enum(GENDERS).nullable(),
  previousSchool: z.string().nullable(),
  guardianName: z.string(),
  guardianRelation: z.enum(RELATIONS),
  guardianPhone: z.string(),
  guardianEmail: z.string().nullable(),
  note: z.string().nullable(),
  /** The note given with the last move. */
  stageNote: z.string().nullable(),
  stageChangedAt: z.string(),
  stageChangedBy: z.string().nullable(),
  /** Stages it can move to now. */
  moves: z.array(z.enum(ADMISSION_STAGES)),
  /** Seats of its class for the year (null: no limit set); offers and admissions take seats. */
  seats: z.object({
    total: z.number().int().nullable(),
    offered: z.number().int(),
    admitted: z.number().int(),
  }),
  /** The student made from it, once admitted. */
  studentId: z.uuid().nullable(),
  createdAt: z.string(),
});
export type Application = z.infer<typeof ApplicationSchema>;

export const ApplicationListSchema = z.object({
  data: z.array(ApplicationSchema),
  counts: z.object({
    all: z.number().int(),
    ...(Object.fromEntries(ADMISSION_STAGES.map((s) => [s, z.number().int()])) as Record<
      AdmissionStage,
      z.ZodNumber
    >),
  }),
});
export type ApplicationList = z.infer<typeof ApplicationListSchema>;

export const AdmissionOptionsSchema = z.object({
  /** Years from the current one on, each with its classes in ladder order. */
  years: z.array(
    z.object({
      id: z.uuid(),
      label: z.string(),
      isCurrent: z.boolean(),
      classes: z.array(
        z.object({
          id: z.uuid(),
          label: z.string(),
          sections: z.array(z.object({ id: z.uuid(), name: z.string() })),
        }),
      ),
    }),
  ),
});
export type AdmissionOptions = z.infer<typeof AdmissionOptionsSchema>;

/** Seats and the test stage per class for a year (admissions.md §13 (3), (8)–(11)). */
export const SeatsQuerySchema = z.object({ yearId: z.uuid() });
export const SeatsSchema = z.object({
  yearId: z.uuid(),
  /** Whether this user can change seats and offer beyond them. */
  canManage: z.boolean(),
  classes: z.array(
    z.object({
      classId: z.uuid(),
      label: z.string(),
      /** null: no limit set. */
      seats: z.number().int().nullable(),
      test: z.boolean(),
      offered: z.number().int(),
      admitted: z.number().int(),
      waitlisted: z.number().int(),
      /** Enquiry, Applied and Test / interview. */
      inProgress: z.number().int(),
    }),
  ),
});
export type Seats = z.infer<typeof SeatsSchema>;

export const SeatsPutSchema = z.object({
  yearId: z.uuid(),
  classes: z
    .array(
      z.object({
        classId: z.uuid(),
        seats: z
          .number({ error: 'Enter a number of seats' })
          .int('Whole seats only')
          .min(0, 'Seats can’t be negative')
          .max(2000, 'Up to 2,000 seats')
          .nullable(),
        test: z.boolean(),
      }),
    )
    .min(1)
    .max(100)
    .refine((v) => new Set(v.map((c) => c.classId)).size === v.length, 'Each class once'),
});
export type SeatsPut = z.input<typeof SeatsPutSchema>;

/**
 * Admit an offered application: the student is made from it with these details (admissions.md
 * §13 (12)–(16)). Names and the parent come from the application.
 */
export const ApplicationAdmitSchema = z.object({
  sectionId: z.uuid({ error: 'Choose the section' }),
  rollNo: z.number().int().min(1).max(999).nullable().optional(),
  /** Blank → the next admission number. */
  admissionNo: opt(AdmissionNoSchema),
  admittedOn: z.iso.date().optional(),
  gender: z.enum(GENDERS, { error: 'Choose a gender' }),
  dob: z.iso
    .date({ error: 'Enter the date of birth' })
    .refine((d) => d <= todayIst(), 'Date of birth is in the future'),
});
export type ApplicationAdmit = z.input<typeof ApplicationAdmitSchema>;
