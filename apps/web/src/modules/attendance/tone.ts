import type { AttendanceStatus } from '@usms/shared';

/** Status chip colours. The letter and the accessible label carry the meaning, never colour alone. */
export const STATUS_TONE: Record<AttendanceStatus, string> = {
  present: 'border-success/40 bg-success/15 text-success',
  absent: 'border-danger/40 bg-danger/15 text-danger',
  late: 'border-warning/40 bg-warning/15 text-warning',
  half_day: 'border-info/40 bg-info/15 text-info',
  leave: 'border-border-strong bg-surface-3 text-text',
};
