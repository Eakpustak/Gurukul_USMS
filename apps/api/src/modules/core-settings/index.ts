// Public API of core.settings.
export {
  ensureSchoolProfile,
  currentYearContext,
  getAcademicYear,
  peekNumber,
  takeNumber,
  getBootstrapSettings,
  getSchoolContact,
  resolveAcademicYear,
} from './services/settings.service.js';

/** School calendar: is the school open on a date / which days in a range (for attendance). */
export { academicYearOn, schoolDay, schoolDays } from './services/calendar.service.js';
