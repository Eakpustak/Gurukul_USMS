import { useState } from 'react';

/**
 * The last value that wasn't null. A dialog opened for "this receipt" or "this school" closes by
 * setting it to null; drawing its content from the kept value lets the content stay while the
 * dialog plays its closing movement, instead of vanishing at once (UX-016).
 */
export function useKept<T>(value: T | null | undefined): T | null | undefined {
  const [kept, setKept] = useState(value);
  if (value != null && value !== kept) setKept(value);
  return value ?? kept;
}
