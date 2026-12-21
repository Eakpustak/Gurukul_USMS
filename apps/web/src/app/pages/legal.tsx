import type { ReactNode } from 'react';

/** Where questions about the terms and personal data go, besides the school office. */
export const LEGAL_CONTACT = 'contact@eakpustak.com';

/** One part of a legal page: a heading, then its text. */
export function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 text-[0.964rem] leading-relaxed">
      <h2 className="text-lg font-semibold tracking-[-0.01em]">{title}</h2>
      {children}
    </section>
  );
}

export function List({ items }: { items: string[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-5 marker:text-muted">
      {items.map((i) => (
        <li key={i}>{i}</li>
      ))}
    </ul>
  );
}

/** The contact address as a mail link. */
export function Contact() {
  return (
    <a href={`mailto:${LEGAL_CONTACT}`} className="text-brand-text underline underline-offset-2">
      {LEGAL_CONTACT}
    </a>
  );
}
