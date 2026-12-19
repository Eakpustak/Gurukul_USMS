import { intlLocale, language } from './i18n';

/**
 * Dates in the parent's language. Chrome has no Odia date names and silently shows English, so
 * Odia names are our own, put in place of the English ones.
 */
const OR = {
  month: [
    'ଜାନୁଆରୀ',
    'ଫେବୃଆରୀ',
    'ମାର୍ଚ୍ଚ',
    'ଅପ୍ରେଲ',
    'ମଇ',
    'ଜୁନ',
    'ଜୁଲାଇ',
    'ଅଗଷ୍ଟ',
    'ସେପ୍ଟେମ୍ବର',
    'ଅକ୍ଟୋବର',
    'ନଭେମ୍ବର',
    'ଡିସେମ୍ବର',
  ],
  long: ['ରବିବାର', 'ସୋମବାର', 'ମଙ୍ଗଳବାର', 'ବୁଧବାର', 'ଗୁରୁବାର', 'ଶୁକ୍ରବାର', 'ଶନିବାର'],
  short: ['ରବି', 'ସୋମ', 'ମଙ୍ଗଳ', 'ବୁଧ', 'ଗୁରୁ', 'ଶୁକ୍ର', 'ଶନି'],
  narrow: ['ର', 'ସୋ', 'ମ', 'ବୁ', 'ଗୁ', 'ଶୁ', 'ଶ'],
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface DateFormat {
  format(d: Date): string;
}

export function dateFormat(options: Intl.DateTimeFormatOptions): DateFormat {
  if (language() !== 'or') return new Intl.DateTimeFormat(intlLocale(), options);
  const english = new Intl.DateTimeFormat('en-IN', options);
  const { timeZone } = options;
  const month = new Intl.DateTimeFormat('en-US', { timeZone, month: 'numeric' });
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' });
  return {
    format: (d) =>
      english
        .formatToParts(d)
        .map((p) => {
          if (p.type === 'month' && !/^\d+$/.test(p.value))
            return OR.month[Number(month.format(d)) - 1];
          if (p.type === 'weekday')
            return OR[options.weekday ?? 'long'][DAYS.indexOf(weekday.format(d))];
          return p.value;
        })
        .join(''),
  };
}

type Unit = 'minute' | 'hour' | 'day';
const OR_UNIT: Record<Unit, string> = { minute: 'ମିନିଟ୍', hour: 'ଘଣ୍ଟା', day: 'ଦିନ' };

/** "5 minutes ago", "yesterday". */
export function relativeFormat(): { format(n: number, unit: Unit): string } {
  if (language() !== 'or') return new Intl.RelativeTimeFormat(intlLocale(), { numeric: 'auto' });
  return {
    format: (n, unit) => {
      if (unit === 'day' && n === -1) return 'ଗତକାଲି';
      if (unit === 'day' && n === 1) return 'ଆସନ୍ତାକାଲି';
      return `${Math.abs(n)} ${OR_UNIT[unit]} ${n > 0 ? 'ପରେ' : 'ପୂର୍ବେ'}`;
    },
  };
}
