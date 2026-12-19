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

/** Every theme a person can choose. `swatch`: page, card and text colours from tokens.css. */
export const THEMES = [
  { key: 'system', label: 'System', mode: null, swatch: null },
  { key: 'light', label: 'Light', mode: 'light', swatch: ['#eceef1', '#f6f7f9', '#1c2127'] },
  { key: 'sand', label: 'Sand', mode: 'light', swatch: ['#f3eee2', '#faf6ec', '#2a251b'] },
  { key: 'mist', label: 'Mist', mode: 'light', swatch: ['#ebf0f6', '#f6f9fc', '#16202e'] },
  { key: 'dark', label: 'Dark', mode: 'dark', swatch: ['#000000', '#0a0a0a', '#ededed'] },
  { key: 'dim', label: 'Dim', mode: 'dark', swatch: ['#1c2027', '#232830', '#eceff4'] },
  { key: 'midnight', label: 'Midnight', mode: 'dark', swatch: ['#0b1020', '#111830', '#e8ecf7'] },
  { key: 'forest', label: 'Forest', mode: 'dark', swatch: ['#0a1410', '#101d17', '#e6f0ea'] },
] as const;
export type ThemePref = (typeof THEMES)[number]['key'];
/** The backgrounds EakPustak can give a school's Light theme (ADR-029), softest choice first. */
export const LIGHT_SWATCHES = {
  soft: ['#eceef1', '#f6f7f9', '#1c2127'],
  dim: ['#dde1e5', '#eaecef', '#191d22'],
  warm: ['#eee8dc', '#f7f2e7', '#2a251b'],
  white: ['#fafafa', '#ffffff', '#171717'],
} as const;
export type LightBackground = keyof typeof LIGHT_SWATCHES;
/** A school's own colours as CSS variables, for dark and light themes. */
export type ThemeColours = Record<'dark' | 'light', Record<string, string>>;

interface ThemeCtx {
  pref: ThemePref;
  resolved: 'dark' | 'light';
  setPref: (p: ThemePref) => void;
  /** null: EakPustak's own colours. */
  setColours: (c: ThemeColours | null) => void;
  /** Background of the Light theme. */
  light: LightBackground;
  setLight: (l: LightBackground) => void;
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
  initialColours = null,
  initialLight = 'soft',
}: {
  children: ReactNode;
  initialColours?: ThemeColours | null;
  initialLight?: LightBackground;
  onChange?: (p: ThemePref) => void;
}) {
  const [pref, setPrefState] = useState<ThemePref>(() =>
    read(
      KEY,
      THEMES.map((t) => t.key),
      'dark',
    ),
  );
  const [colours, setColours] = useState(initialColours);
  const [light, setLight] = useState(initialLight);
  const [sysDark, setSysDark] = useState(systemDark);

  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const fn = () => setSysDark(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);

  const resolved = THEMES.find((t) => t.key === pref)?.mode ?? (sysDark ? 'dark' : 'light');

  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.palette = pref;
  }, [resolved, pref]);

  // Only the plain Light theme: Sand and Mist are a person's own choice of background.
  const plainLight = resolved === 'light' && (pref === 'light' || pref === 'system');
  useEffect(() => {
    if (plainLight) document.documentElement.dataset.light = light;
    else delete document.documentElement.dataset.light;
  }, [plainLight, light]);

  useEffect(() => {
    const { style } = document.documentElement;
    const own = Object.entries(colours?.[resolved] ?? {});
    for (const [k, v] of own) style.setProperty(k, v);
    return () => own.forEach(([k]) => style.removeProperty(k));
  }, [colours, resolved]);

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

  const value = useMemo(
    () => ({ pref, resolved, setPref, setColours, light, setLight }),
    [pref, resolved, setPref, light],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTheme must be used inside <ThemeProvider>');
  return v;
}

const OPTIONS: Array<{ key: 'dark' | 'light' | 'system'; label: string; Icon: typeof Sun }> = [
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

/** Every theme as a small picture of itself. `text` translates the names. */
export function ThemePicker({
  className,
  label = 'Theme',
  text = (s) => s,
}: {
  className?: string;
  label?: string;
  text?: (s: string) => string;
}) {
  const { pref, setPref, light } = useTheme();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('grid grid-cols-4 gap-x-1 gap-y-2', className)}
    >
      {THEMES.map((t) => ({
        ...t,
        swatch: t.key === 'light' ? LIGHT_SWATCHES[light] : t.swatch,
      })).map(({ key, label: name, swatch }) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={pref === key}
          onClick={() => setPref(key)}
          className={cn(
            'flex flex-col items-center gap-1 rounded-[var(--radius-input)] px-0.5 py-1 text-xs transition-colors hover:bg-surface-2',
            pref === key ? 'font-medium text-text' : 'text-muted',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'grid h-8 w-full place-items-center rounded-[var(--radius-input)] border',
              pref === key ? 'border-brand ring-1 ring-brand' : 'border-border-strong',
              !swatch && 'bg-surface-2',
            )}
            style={
              swatch
                ? {
                    background: `linear-gradient(90deg, ${swatch[0]} 50%, ${swatch[1]} 50%)`,
                    color: swatch[2],
                  }
                : undefined
            }
          >
            {pref === key ? (
              <Check className="size-4" />
            ) : swatch ? (
              <span className="text-sm">Aa</span>
            ) : (
              <Monitor className="size-4" />
            )}
          </span>
          {text(name)}
        </button>
      ))}
    </div>
  );
}
