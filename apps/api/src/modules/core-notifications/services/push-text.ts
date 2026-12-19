/**
 * What a locked phone may show (ADR-030 (8)): no names, marks, amounts or anything about health.
 * The real text stays in the app. A type not listed here gets the general line, so a new kind of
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

export const pushLine = (type: string) => LINES[type.split('.')[0]!] ?? GENERAL_LINE;
