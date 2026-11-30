// Public API of core.settings.
export {
  ensureSchoolProfile,
  currentYearContext,
  getAcademicYear,
  listAcademicYears,
  peekNumber,
  takeNumber,
  getBootstrapSettings,
  getSchoolContact,
  resolveAcademicYear,
} from './services/settings.service.js';

/** School calendar: is the school open on a date / which days in a range (for attendance). */
export {
  academicYearOn,
  holidaysBetween,
  schoolDay,
  schoolDays,
} from './services/calendar.service.js';
