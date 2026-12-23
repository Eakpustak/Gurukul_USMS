import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from './i18n';
import hi from './i18n/hi';
import { bodyOf, titleOf } from './notification-text';

afterEach(() => setLanguage('en', {}));

const absent = {
  title: 'Asha is marked absent today',
  body: 'Now marked Absent.',
  text: {
    title: { key: '{name} is marked absent today', vars: { name: 'Asha' } },
    body: { key: 'Now marked {status}.', vars: { status: 'Absent' }, labels: ['status'] },
  },
};

describe('notification lines', () => {
  it('reads the English as sent', () => {
    expect(titleOf(absent)).toBe('Asha is marked absent today');
    expect(bodyOf(absent)).toBe('Now marked Absent.');
  });
  it('says a pattern in the parent’s language, labels included, names as they are', () => {
    setLanguage('hi', hi);
    expect(titleOf(absent)).toBe('Asha आज अनुपस्थित दर्ज हैं');
    expect(bodyOf(absent)).toBe(`अब दर्ज है: ${hi.Absent}।`);
  });
  it('leaves plain lines alone', () => {
    setLanguage('hi', hi);
    expect(titleOf({ title: 'Payslip ready', text: null })).toBe('Payslip ready');
  });
});
