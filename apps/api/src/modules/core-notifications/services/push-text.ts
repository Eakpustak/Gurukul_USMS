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

/**
 * The same lines in the parent app's languages (docs/I18N.md): drafts until a native speaker has
 * checked them. `push.test.ts` checks every English line has both.
 */
export const PUSH_TRANSLATIONS: Record<string, { hi: string; or: string }> = {
  'There’s an attendance update.': {
    hi: 'उपस्थिति के बारे में नई जानकारी है।',
    or: 'ଉପସ୍ଥିତି ବିଷୟରେ ନୂଆ ଖବର ଅଛି।',
  },
  'There’s a homework update.': {
    hi: 'होमवर्क के बारे में नई जानकारी है।',
    or: 'ଗୃହକାର୍ଯ୍ୟ ବିଷୟରେ ନୂଆ ଖବର ଅଛି।',
  },
  'There’s something new in the class diary.': {
    hi: 'कक्षा की डायरी में कुछ नया है।',
    or: 'ଶ୍ରେଣୀ ଡାଏରୀରେ କିଛି ନୂଆ ଅଛି।',
  },
  'There’s an exams update.': {
    hi: 'परीक्षा के बारे में नई जानकारी है।',
    or: 'ପରୀକ୍ଷା ବିଷୟରେ ନୂଆ ଖବର ଅଛି।',
  },
  'There’s a fees update.': {
    hi: 'फ़ीस के बारे में नई जानकारी है।',
    or: 'ଫି ବିଷୟରେ ନୂଆ ଖବର ଅଛି।',
  },
  'There’s a new notice.': { hi: 'एक नई सूचना है।', or: 'ଗୋଟିଏ ନୂଆ ସୂଚନା ଅଛି।' },
  'There’s a school event update.': {
    hi: 'स्कूल के कार्यक्रम के बारे में नई जानकारी है।',
    or: 'ସ୍କୁଲ କାର୍ଯ୍ୟକ୍ରମ ବିଷୟରେ ନୂଆ ଖବର ଅଛି।',
  },
  'There’s a timetable update.': {
    hi: 'समय-सारणी के बारे में नई जानकारी है।',
    or: 'ସମୟ ସାରଣୀ ବିଷୟରେ ନୂଆ ଖବର ଅଛି।',
  },
  'There’s a library update.': {
    hi: 'लाइब्रेरी के बारे में नई जानकारी है।',
    or: 'ଲାଇବ୍ରେରୀ ବିଷୟରେ ନୂଆ ଖବର ଅଛି।',
  },
  'There’s a security notice about your account.': {
    hi: 'आपके खाते के बारे में सुरक्षा सूचना है।',
    or: 'ଆପଣଙ୍କ ଖାତା ବିଷୟରେ ସୁରକ୍ଷା ସୂଚନା ଅଛି।',
  },
  'There’s something new for you.': {
    hi: 'आपके लिए कुछ नया है।',
    or: 'ଆପଣଙ୍କ ପାଇଁ କିଛି ନୂଆ ଅଛି।',
  },
  'There’s a health update about your child.': {
    hi: 'आपके बच्चे के स्वास्थ्य के बारे में नई जानकारी है।',
    or: 'ଆପଣଙ୍କ ପିଲାର ସ୍ୱାସ୍ଥ୍ୟ ବିଷୟରେ ନୂଆ ଖବର ଅଛି।',
  },
};

/** All the English lines, for the test. */
export const ALL_PUSH_LINES = [
  ...new Set([...Object.values(LINES), ...Object.values(TYPE_LINES), GENERAL_LINE]),
];

/** The locked-phone line for this kind of notification, in `lang` ('hi' / 'or') when given. */
export const pushLine = (type: string, lang?: string | null) => {
  const line = TYPE_LINES[type] ?? LINES[type.split('.')[0]!] ?? GENERAL_LINE;
  const tr = PUSH_TRANSLATIONS[line];
  return (lang === 'hi' || lang === 'or') && tr ? tr[lang] : line;
};
