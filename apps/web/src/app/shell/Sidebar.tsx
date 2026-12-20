import { Link, useRouterState } from '@tanstack/react-router';
import { ChevronDown, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { cn, Kbd, Logo, Tooltip } from '@usms/ui';
import { t } from '../../lib/i18n';
import { iconFor } from '../../lib/icons';
import type { NavEntry, NavGroup } from './nav';

interface Props {
  schoolName: string;
  core: NavEntry[];
  groups: NavGroup[];
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

const FOLD_KEY = 'usms.sidebar.groups';
/** Up to this many links fit a laptop screen, so nothing starts folded. */
const FITS = 12;

const readFolds = (): Record<string, boolean> => {
  try {
    return (JSON.parse(localStorage.getItem(FOLD_KEY) ?? '{}') as Record<string, boolean>) ?? {};
  } catch {
    return {};
  }
};

/** The link for a page: the longest one its address starts with. */
export function currentEntry(path: string, entries: NavEntry[]): NavEntry | undefined {
  return entries
    .filter((e) => path === e.to || path.startsWith(`${e.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0];
}

function Item({ item, collapsed }: { item: NavEntry; collapsed: boolean }) {
  const Icon = iconFor(item.icon);
  const link = (
    <Link
      to={item.to}
      activeOptions={{ exact: item.to === '/' }}
      className={cn(
        'group relative flex h-9 items-center gap-2.5 rounded-[var(--radius-input)] px-2.5 text-sm text-muted transition-colors',
        'hover:bg-surface-2 hover:text-text',
        'data-[status=active]:bg-nav-active data-[status=active]:font-medium data-[status=active]:text-nav-active-text',
        collapsed && 'justify-center px-0',
      )}
    >
      <Icon className="size-4 shrink-0" strokeWidth={1.75} />
      {collapsed ? (
        <span className="sr-only">{t(item.label)}</span>
      ) : (
        <span className="truncate">{t(item.label)}</span>
      )}
    </Link>
  );
  return collapsed ? (
    <Tooltip
      side="right"
      content={
        <>
          {t(item.label)}
          {item.shortcut ? <Kbd>{item.shortcut}</Kbd> : null}
        </>
      }
    >
      {link}
    </Tooltip>
  ) : (
    link
  );
}

function Group({
  group,
  open,
  onToggle,
}: {
  group: NavGroup;
  open: boolean;
  onToggle: () => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="flex h-9 items-center justify-between rounded-[var(--radius-input)] px-2.5 text-xs font-medium text-muted transition-colors hover:bg-surface-2 hover:text-text"
      >
        {t(group.label)}
        <ChevronDown
          aria-hidden
          className={cn(
            'size-3.5 transition-transform duration-150 motion-reduce:transition-none',
            !open && '-rotate-90',
          )}
        />
      </button>
      <div id={id} hidden={!open} className="pb-1.5">
        {open ? group.items.map((i) => <Item key={i.to} item={i} collapsed={false} />) : null}
      </div>
    </div>
  );
}

/** The desktop menu: Home and Calendar, then foldable groups. Phones have `PhoneMenu`. */
export function Sidebar({ schoolName, core, groups, collapsed, onToggleCollapsed }: Props) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const entries = groups.flatMap((g) => g.items);
  const here = currentEntry(path, entries);
  const active = groups.find((g) => here && g.items.includes(here))?.label;
  const [folds, setFolds] = useState(readFolds);
  useEffect(() => localStorage.setItem(FOLD_KEY, JSON.stringify(folds)), [folds]);
  // Arriving in a folded group opens it; folding it again while there is still allowed.
  useEffect(() => {
    if (active) setFolds((f) => (f[active] === false ? { ...f, [active]: true } : f));
  }, [active]);
  const isOpen = (label: string) => folds[label] ?? (entries.length <= FITS || label === active);

  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-2 p-3">
      <div
        className={cn('flex h-10 items-center gap-2 px-0.5', collapsed && 'justify-center px-0')}
      >
        <Logo className="size-9" />
        {!collapsed ? (
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold tracking-[-0.01em]">{schoolName}</p>
            <p className="text-xs text-muted">Gurukul</p>
          </div>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-0.5 overflow-y-auto">
        {core.map((i) => (
          <Item key={i.to} item={i} collapsed={collapsed} />
        ))}
        <div aria-hidden className="mx-2.5 my-2 h-px shrink-0 bg-border" />
        {groups.map((g) =>
          collapsed || g.items.length === 1 ? (
            g.items.map((i) => <Item key={i.to} item={i} collapsed={collapsed} />)
          ) : (
            <Group
              key={g.label}
              group={g}
              open={isOpen(g.label)}
              onToggle={() => setFolds((f) => ({ ...f, [g.label]: !isOpen(g.label) }))}
            />
          ),
        )}
      </div>
      <Tooltip
        side="right"
        content={
          <>
            {collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            <Kbd>⌘B</Kbd>
          </>
        }
      >
        <button
          type="button"
          onClick={onToggleCollapsed}
          className={cn(
            'flex h-9 items-center gap-2.5 rounded-[var(--radius-input)] px-2.5 text-sm text-muted hover:bg-surface-2 hover:text-text',
            collapsed && 'justify-center px-0',
          )}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          {!collapsed ? 'Collapse' : null}
        </button>
      </Tooltip>
    </nav>
  );
}
