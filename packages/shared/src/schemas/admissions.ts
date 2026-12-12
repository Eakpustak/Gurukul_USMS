import { z } from 'zod';
import { OnlineCheckoutSchema } from './fees.js';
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
  /** Turn the public online form on or off and set its year, intro and consent text (principal). */
  form: 'admissions:form:manage',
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
  /** On an RTE seat the state allotted (rte.md §13 (3)); needs the RTE module on. */
  rte: z.boolean().optional(),
  rteRef: opt(z.string().trim().max(60, 'Up to 60 characters')),
  rteAllottedOn: opt(
    z.iso.date().refine((d) => d <= todayIst(), 'The allotment date is in the future'),
  ),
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
  /** Child and parent details are null once erased (`erasedAt`). */
  firstName: z.string().nullable(),
  /** When the details were erased (§13 (19)): never admitted, a year after its year ended. */
  erasedAt: z.string().nullable(),
  lastName: z.string().nullable(),
  dob: z.string().nullable(),
  gender: z.enum(GENDERS).nullable(),
  previousSchool: z.string().nullable(),
  guardianName: z.string().nullable(),
  guardianRelation: z.enum(RELATIONS).nullable(),
  guardianPhone: z.string().nullable(),
  guardianEmail: z.string().nullable(),
  note: z.string().nullable(),
  /** The note given with the last move. */
  stageNote: z.string().nullable(),
  /** On an RTE seat (rte.md §13 (3)), with the allotment details. */
  rte: z.object({ ref: z.string().nullable(), allottedOn: z.string().nullable() }).nullable(),
  stageChangedAt: z.string(),
  stageChangedBy: z.string().nullable(),
  /** Stages it can move to now. */
  moves: z.array(z.enum(ADMISSION_STAGES)),
  /** Seats of its class for the year (null: no limit set); offers and admissions take seats. */
  seats: z.object({
    total: z.number().int().nullable(),
    offered: z.number().int(),
    admitted: z.number().int(),
    /** RTE seats kept within `total` and how many are offered or admitted (null: none kept). */
    rte: z.object({ total: z.number().int(), taken: z.number().int() }).nullable(),
  }),
  /** The student made from it, once admitted. */
  studentId: z.uuid().nullable(),
  /**
   * The class's admission form fee (§13 (28)–(29)): the amount (null: none) and the paid
   * receipt, if any. `receipt` is null while fees is off.
   */
  formFee: z.object({
    amountPaise: z.number().int().nullable(),
    receipt: z
      .object({
        paymentId: z.uuid(),
        receiptNo: z.string(),
        amountPaise: z.number().int(),
        mode: z.enum(['cash', 'upi', 'card', 'online']),
        paidAt: z.string(),
      })
      .nullable(),
  }),
  /** Online form: the consent wording the parent agreed to, and when. */
  consent: z.object({ text: z.string(), at: z.string() }).nullable(),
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
  /** RTE seats are counted (the RTE module is on). */
  rteOn: z.boolean(),
  classes: z.array(
    z.object({
      classId: z.uuid(),
      label: z.string(),
      /** null: no limit set. */
      seats: z.number().int().nullable(),
      test: z.boolean(),
      /** Admission form fee in paise; null: none (§13 (28)). */
      formFeePaise: z.number().int().nullable(),
      /** RTE seats kept within `seats` (rte.md §13 (3)); null: none. */
      rteSeats: z.number().int().nullable(),
      /** RTE applications offered or admitted. */
      rteTaken: z.number().int(),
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
      z
        .object({
          classId: z.uuid(),
          seats: z
            .number({ error: 'Enter a number of seats' })
            .int('Whole seats only')
            .min(0, 'Seats can’t be negative')
            .max(2000, 'Up to 2,000 seats')
            .nullable(),
          test: z.boolean(),
          /** Admission form fee in paise (₹1 – ₹1,00,000); null: none. Left out: unchanged. */
          formFeePaise: z
            .number({ error: 'Enter the form fee' })
            .int('Whole paise only')
            .min(100, 'At least ₹1')
            .max(10_000_000, 'Up to ₹1,00,000')
            .nullable()
            .optional(),
          /** RTE seats within `seats` (rte.md §13 (3)); null: none. Left out: unchanged. */
          rteSeats: z
            .number({ error: 'Enter a number of RTE seats' })
            .int('Whole seats only')
            .min(0, 'Seats can’t be negative')
            .max(2000, 'Up to 2,000 seats')
            .nullable()
            .optional(),
        })
        .refine((c) => c.rteSeats == null || c.seats == null || c.rteSeats <= c.seats, {
          path: ['rteSeats'],
          message: 'More RTE seats than seats',
        }),
    )
    .min(1)
    .max(100)
    .refine((v) => new Set(v.map((c) => c.classId)).size === v.length, 'Each class once'),
});
export type SeatsPut = z.input<typeof SeatsPutSchema>;

/** Modes for a form fee at the counter: the ones that count at once (§13 (29)). */
export const FORM_FEE_MODES = ['cash', 'upi', 'card'] as const;
/** Take an application's form fee at the counter (admissions.md §13 (28)–(29)). */
export const ApplicationFormFeeSchema = z.object({
  mode: z.enum(FORM_FEE_MODES, { error: 'Choose how it was paid' }),
  /** UPI / card transaction id. */
  reference: z
    .string()
    .trim()
    .max(60, 'Up to 60 characters')
    .nullish()
    .transform((v) => v || null),
  /** Sent by the client per attempt: a retry with the same key returns the first receipt. */
  idempotencyKey: z.uuid(),
});
export type ApplicationFormFee = z.input<typeof ApplicationFormFeeSchema>;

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

/* ------------------------------------------------- public online form (slice 4) */

/** Limits on the public form (admissions.md §13 (17)–(23)). */
export const FORM_CODE_TTL_MIN = 10;
export const FORM_CODE_TRIES = 3;
export const FORM_CODES_PER_PHONE_HOUR = 3;
export const FORM_CODES_PER_IP_HOUR = 10;
export const FORM_APPLICATIONS_PER_PHONE_YEAR = 3;

/** Default consent; `{school}` becomes the school's name. Schools may write their own. */
export const DEFAULT_ADMISSION_CONSENT =
  'I agree that {school} may use these details to process this admission and to contact me about it.';
export const consentFor = (text: string | null | undefined, school: string) =>
  (text?.trim() || DEFAULT_ADMISSION_CONSENT).replaceAll('{school}', school);

export const FormSettingsSchema = z.object({
  enabled: z.boolean(),
  /** The year the form takes applications for (this year or a later one). */
  yearId: z.uuid().nullable(),
  /** Shown above the form, e.g. last date and documents to bring. */
  intro: z.string().nullable(),
  /** The school's own consent wording; null = the default. */
  consentText: z.string().nullable(),
  /** The wording parents see now ({school} filled in). */
  consentShown: z.string(),
  /** Path of the public page on the school's address. */
  path: z.string(),
  canManage: z.boolean(),
});
export type FormSettings = z.infer<typeof FormSettingsSchema>;

export const FormSettingsPutSchema = z
  .object({
    enabled: z.boolean(),
    yearId: z.uuid().nullable(),
    intro: opt(z.string().trim().max(1000, 'Up to 1,000 characters')),
    consentText: opt(
      z.string().trim().min(20, 'At least 20 characters').max(1000, 'Up to 1,000 characters'),
    ),
  })
  .refine((v) => !v.enabled || !!v.yearId, { path: ['yearId'], message: 'Choose the year' });
export type FormSettingsPut = z.input<typeof FormSettingsPutSchema>;

/** What the public page shows (no sign-in). */
export const PublicFormSchema = z.object({
  school: z.string(),
  year: z.string(),
  intro: z.string().nullable(),
  consent: z.string(),
  classes: z.array(
    z.object({
      id: z.uuid(),
      label: z.string(),
      /** The class's form fee (null: none), §13 (28). */
      formFeePaise: z.number().int().nullable(),
      /** Paid online when sending (§13 (30)); false: paid at the school office (§13 (36)). */
      payOnline: z.boolean(),
      /** The school's online convenience fee on top (§13 (37)); 0 when none or not online. */
      onlineFeePaise: z.number().int(),
    }),
  ),
  codeLength: z.number().int(),
});
export type PublicForm = z.infer<typeof PublicFormSchema>;

export const PublicCodeRequestSchema = z.object({ phone: IndianMobileSchema });
export const PublicCodeSentSchema = z.object({ ok: z.literal(true), expiresIn: z.number().int() });

export const PublicApplicationSchema = z.object({
  phone: IndianMobileSchema,
  code: z
    .string()
    .trim()
    .regex(/^\d{4,8}$/, 'Enter the code from the SMS'),
  classId: z.uuid({ error: 'Choose the class' }),
  firstName: personName,
  lastName: opt(personName),
  dob: z.iso
    .date({ error: 'Enter the date of birth' })
    .refine((d) => d <= todayIst(), 'Date of birth is in the future'),
  gender: z.enum(GENDERS, { error: 'Choose a gender' }),
  guardianName: personName,
  guardianRelation: z.enum(RELATIONS, { error: 'Choose the relation' }),
  guardianEmail: opt(z.email('Enter an email')),
  previousSchool: opt(z.string().trim().max(120, 'Up to 120 characters')),
  note: opt(Note),
  consent: z.literal(true, { error: 'Tick the box to agree' }),
});
export type PublicApplication = z.input<typeof PublicApplicationSchema>;
/**
 * Sent: the application number (and a form fee to pay at the office, if any). Pay: the form
 * waits for its online form fee (§13 (30)); open the gateway checkout, then confirm.
 */
export const PublicApplicationDoneSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('sent'),
    number: z.string(),
    classLabel: z.string(),
    /** A form fee to pay at the school office (no online payments, §13 (36)). */
    formFeeDuePaise: z.number().int().nullable(),
  }),
  z.object({
    status: z.literal('pay'),
    submissionId: z.uuid(),
    classLabel: z.string(),
    checkout: OnlineCheckoutSchema,
  }),
]);
export type PublicApplicationDone = z.infer<typeof PublicApplicationDoneSchema>;

export const PublicSubmissionParamsSchema = z.object({ id: z.uuid() });
/** Where a form waiting for its online fee stands: pending (not paid yet), sent or failed. */
export const PublicSubmissionStatusSchema = z.object({
  status: z.enum(['pending', 'sent', 'failed']),
  number: z.string().nullable(),
  classLabel: z.string(),
  receiptNo: z.string().nullable(),
  failureReason: z.string().nullable(),
});
export type PublicSubmissionStatus = z.infer<typeof PublicSubmissionStatusSchema>;
