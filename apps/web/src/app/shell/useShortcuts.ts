import { useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import type { NavEntry } from './nav';

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

/** ⌘K / Ctrl+K palette, ⌘B sidebar, `?` cheat sheet, and two-key `g x` jumps. */
export function useShortcuts(opts: {
  pages: NavEntry[];
  onPalette: () => void;
  onHelp: () => void;
  onToggleSidebar?: () => void;
}) {
  const navigate = useNavigate();
  const { pages, onPalette, onHelp, onToggleSidebar } = opts;
  useEffect(() => {
    let pendingG = 0;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onPalette();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b' && onToggleSidebar) {
        e.preventDefault();
        onToggleSidebar();
        return;
      }
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '?') {
        e.preventDefault();
        onHelp();
        return;
      }
      if (e.key === 'g') {
        pendingG = Date.now();
        return;
      }
      if (Date.now() - pendingG < 900) {
        const hit = pages.find((p) => p.shortcut === `g ${e.key}`);
        pendingG = 0;
        if (hit) {
          e.preventDefault();
          void navigate({ to: hit.to });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, pages, onPalette, onHelp, onToggleSidebar]);
}
