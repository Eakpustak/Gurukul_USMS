export interface Thought {
  verse: string;
  transliteration: string;
  meaning: string;
  source: string;
}

// Public-domain classical verses.
export const THOUGHTS: readonly Thought[] = [
  {
    verse: 'विद्या ददाति विनयं',
    transliteration: 'vidyā dadāti vinayaṃ',
    meaning: 'Knowledge gives humility.',
    source: 'Hitopadesha',
  },
  {
    verse: 'उद्यमेन हि सिध्यन्ति कार्याणि न मनोरथैः',
    transliteration: 'udyamena hi sidhyanti kāryāṇi na manorathaiḥ',
    meaning: 'Work gets done through effort, not by wishing.',
    source: 'Hitopadesha',
  },
  {
    verse: 'अयं निजः परो वेति गणना लघुचेतसाम्',
    transliteration: 'ayaṃ nijaḥ paro veti gaṇanā laghucetasām',
    meaning: '"Mine or theirs" is how small minds count.',
    source: 'Maha Upanishad',
  },
  {
    verse: 'सत्यमेव जयते',
    transliteration: 'satyameva jayate',
    meaning: 'Truth alone triumphs.',
    source: 'Mundaka Upanishad',
  },
  {
    verse: 'आचार्यात् पादमादत्ते पादं शिष्यः स्वमेधया',
    transliteration: 'ācāryāt pādam ādatte pādaṃ śiṣyaḥ svamedhayā',
    meaning: 'A student learns a quarter from the teacher, a quarter on their own.',
    source: 'Traditional',
  },
];

/** Same verse for everyone on a given IST calendar day. */
export function thoughtFor(date: Date): Thought {
  const ist = new Date(date.getTime() + 330 * 60_000);
  const day = Math.floor(ist.getTime() / 86_400_000);
  return THOUGHTS[day % THOUGHTS.length]!;
}
