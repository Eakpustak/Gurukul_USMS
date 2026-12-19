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

/** The school's logo, for every document a module prints. */
export { embeddable, schoolLogo, schoolLogoUrl, setSchoolLogo } from './services/logo.service.js';

/** School calendar: is the school open on a date / which days in a range (for attendance). */
export {
  academicYearOn,
  holidaysBetween,
  schoolDay,
  schoolDays,
} from './services/calendar.service.js';

/** Setup guide progress for one school (platform console); call inside the school. */
export { setupProgress } from './services/setup.service.js';
