import { Check, Monitor, Moon, Sun } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { cn } from '../lib/cn.js';

export type ThemePref = 'dark' | 'light' | 'system';
export type Accent = 'violet' | 'saffron' | 'pink' | 'mint' | 'sky';
export const ACCENTS: Array<{ key: Accent; label: string; swatch: string }> = [
  { key: 'violet', label: 'Violet', swatch: '#7c5cff' },
  { key: 'saffron', label: 'Saffron', swatch: '#ff9f1c' },
  { key: 'pink', label: 'Pink', swatch: '#ff5c93' },
  { key: 'mint', label: 'Mint', swatch: '#2ee6a6' },
  { key: 'sky', label: 'Sky', swatch: '#4cc9ff' },
];

interface ThemeCtx {
  pref: ThemePref;
  resolved: 'dark' | 'light';
  accent: Accent;
  setPref: (p: ThemePref) => void;
  setAccent: (a: Accent) => void;
}
const Ctx = createContext<ThemeCtx | null>(null);
const KEY = 'usms.theme';
const ACCENT_KEY = 'usms.accent';

const systemDark = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

function read<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key) as T | null;
    return v && allowed.includes(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

export function ThemeProvider({
  children,
  onChange,
}: {
  children: ReactNode;
  onChange?: (p: ThemePref) => void;
}) {
  const [pref, setPrefState] = useState<ThemePref>(() =>
    read(KEY, ['dark', 'light', 'system'] as const, 'dark'),
  );
  const [accent, setAccentState] = useState<Accent>(() =>
    read(
      ACCENT_KEY,
      ACCENTS.map((a) => a.key),
      'violet',
    ),
  );
  const [sysDark, setSysDark] = useState(systemDark);

  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const fn = () => setSysDark(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);

  const resolved = pref === 'system' ? (sysDark ? 'dark' : 'light') : pref;

  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    if (accent === 'violet') delete document.documentElement.dataset.accent;
    else document.documentElement.dataset.accent = accent;
  }, [resolved, accent]);

  const setPref = useCallback(
    (p: ThemePref) => {
      setPrefState(p);
      try {
        localStorage.setItem(KEY, p);
      } catch {
        /* private mode */
      }
      onChange?.(p);
    },
    [onChange],
  );
  const setAccent = useCallback((a: Accent) => {
    setAccentState(a);
    try {
      localStorage.setItem(ACCENT_KEY, a);
    } catch {
      /* private mode */
    }
  }, []);

  const value = useMemo(
    () => ({ pref, resolved, accent, setPref, setAccent }),
    [pref, resolved, accent, setPref, setAccent],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTheme must be used inside <ThemeProvider>');
  return v;
}

const OPTIONS: Array<{ key: ThemePref; label: string; Icon: typeof Sun }> = [
  { key: 'dark', label: 'Dark', Icon: Moon },
  { key: 'light', label: 'Light', Icon: Sun },
  { key: 'system', label: 'System', Icon: Monitor },
];

/** Segmented theme control. */
export function ThemeSwitch({ className }: { className?: string }) {
  const { pref, setPref } = useTheme();
  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className={cn('inline-flex rounded-full border border-border bg-surface-2 p-0.5', className)}
    >
      {OPTIONS.map(({ key, label, Icon }) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={pref === key}
          aria-label={label}
          title={label}
          onClick={() => setPref(key)}
          className={cn(
            'grid size-8 place-items-center rounded-full text-muted transition-colors',
            pref === key ? 'bg-surface-1 text-text shadow-card' : 'hover:text-text',
          )}
        >
          <Icon className="size-4" />
        </button>
      ))}
    </div>
  );
}

export function AccentPicker({ className }: { className?: string }) {
  const { accent, setAccent } = useTheme();
  return (
    <div role="radiogroup" aria-label="Accent colour" className={cn('flex gap-2', className)}>
      {ACCENTS.map((a) => (
        <button
          key={a.key}
          type="button"
          role="radio"
          aria-checked={accent === a.key}
          aria-label={a.label}
          title={a.label}
          onClick={() => setAccent(a.key)}
          className="grid size-8 place-items-center rounded-full ring-offset-2 ring-offset-surface-1 transition-transform hover:scale-110 aria-checked:ring-2 aria-checked:ring-text"
          style={{ background: a.swatch }}
        >
          {accent === a.key ? <Check className="size-4 text-black/70" /> : null}
        </button>
      ))}
    </div>
  );
}
