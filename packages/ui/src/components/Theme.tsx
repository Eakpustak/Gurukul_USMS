import { Monitor, Moon, Sun } from 'lucide-react';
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

interface ThemeCtx {
  pref: ThemePref;
  resolved: 'dark' | 'light';
  setPref: (p: ThemePref) => void;
}
const Ctx = createContext<ThemeCtx | null>(null);
const KEY = 'usms.theme';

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
  }, [resolved]);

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

  const value = useMemo(() => ({ pref, resolved, setPref }), [pref, resolved, setPref]);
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
      className={cn('inline-flex rounded-full border border-border bg-surface-1 p-0.5', className)}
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
            'grid size-7 place-items-center rounded-full text-muted transition-colors',
            pref === key ? 'bg-surface-3 text-text' : 'hover:text-text',
          )}
        >
          <Icon className="size-3.5" />
        </button>
      ))}
    </div>
  );
}
