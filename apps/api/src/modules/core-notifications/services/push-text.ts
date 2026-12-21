/**
 * What a locked phone may show (ADR-030 (8)): no names, marks, amounts or health details. The
 * real text stays in the app. A type not listed here gets the general line, so a new kind of
 * notification can never leak by being forgotten.
 */
const LINES: Record<string, string> = {
  attendance: 'There’s an attendance update.',
  homework: 'There’s a homework update.',
  diary: 'There’s something new in the class diary.',
  exams: 'There’s an exams update.',
  fees: 'There’s a fees update.',
  communication: 'There’s a new notice.',
  events: 'There’s a school event update.',
  timetable: 'There’s a timetable update.',
  'library-books': 'There’s a library update.',
  security: 'There’s a security notice about your account.',
};
export const GENERAL_LINE = 'There’s something new for you.';

/**
 * One kind of notification, where its area as a whole may not have a line. Health to parents says
 * only that there is something about their child's health (decided 2026-12-21); the nurse's
 * notices and anything else about health keep the general line.
 */
const TYPE_LINES: Record<string, string> = {
  'health.visit': 'There’s a health update about your child.',
  'health.suggestion.accepted': 'There’s a health update about your child.',
  'health.suggestion.declined': 'There’s a health update about your child.',
};

export const pushLine = (type: string) =>
  TYPE_LINES[type] ?? LINES[type.split('.')[0]!] ?? GENERAL_LINE;
