import { useEffect } from 'react';

const KEY = 'usms.section';

/**
 * The section a teacher's page opens on: the one in the address, else the one they last chose on
 * this device (Diary and Homework share it), else `own` or the first.
 */
export function useSection<S extends { id: string }>(
  sections: readonly S[],
  inAddress: string | undefined,
  own?: (s: S) => boolean,
): S | undefined {
  const by = (id: string | null | undefined) => sections.find((s) => s.id === id);
  const section =
    by(inAddress) ?? by(localStorage.getItem(KEY)) ?? (own && sections.find(own)) ?? sections[0];
  // Only a choice is remembered, not the section the page opened on by itself.
  const chosen = by(inAddress)?.id;
  useEffect(() => {
    if (chosen) localStorage.setItem(KEY, chosen);
  }, [chosen]);
  return section;
}
