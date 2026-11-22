import { cn } from '../lib/cn.js';

const GRADIENTS = [
  'from-[#7c5cff] to-[#ff5c93]',
  'from-[#ff9f1c] to-[#ff5c93]',
  'from-[#2ee6a6] to-[#4cc9ff]',
  'from-[#4cc9ff] to-[#7c5cff]',
  'from-[#ff5c93] to-[#ff9f1c]',
];

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (
    (parts[0]?.[0] ?? '?') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')
  ).toUpperCase();
}

/** Default avatar = gradient initials (DESIGN §5). Colour is stable per name. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br font-display text-xs font-semibold text-white',
        GRADIENTS[h % GRADIENTS.length],
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
