import { describe, expect, it } from 'vitest';
import { isbnForms, normaliseIsbn, readBookCode } from './schemas/library-books.js';

describe('book codes', () => {
  it('knows our number from an ISBN, as typed or scanned', () => {
    expect(readBookCode(' 1042 ')).toEqual({ accessionNo: 1042 });
    expect(readBookCode('978-93-90166-26-8')).toEqual({ isbn: '9789390166268' });
    for (const bad of ['', '0', '12345678', '9789390166267', 'abc'])
      expect(readBookCode(bad)).toBeNull();
  });

  it('finds the other length of an ISBN, both ways', () => {
    expect(isbnForms('9789390166268')).toEqual(['9789390166268', '9390166268']);
    expect(isbnForms('9390166268')).toEqual(['9390166268', '9789390166268']);
    expect(isbnForms('080442957X')[1]).toBe('9780804429573');
    expect(isbnForms('9780804429573')[1]).toBe('080442957X');
    for (const i of ['0306406152', '9780140328721'])
      for (const f of isbnForms(i)) expect(normaliseIsbn(f)).toBe(f);
    // 979 numbers have no short form.
    expect(isbnForms('9791234567896')).toEqual(['9791234567896']);
  });
});
