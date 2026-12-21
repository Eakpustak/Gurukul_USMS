import { Link, useRouterState } from '@tanstack/react-router';
import { ChevronDown, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Avatar, cn, Kbd, Logo, Tooltip } from '@usms/ui';
import { t } from '../../lib/i18n';
import { iconFor } from '../../lib/icons';
import { currentEntry, litWhen, type NavEntry, type NavGroup } from './nav';
import { roleLabel } from './roles';

interface Props {
  schoolName: string;
  core: NavEntry[];
  groups: NavGroup[];
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** The signed-in person, at the foot of the menu: opens their profile (#77). */
  user?: { name: string; roles: readonly string[] };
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

function Item({ item, collapsed, here }: { item: NavEntry; collapsed: boolean; here?: NavEntry }) {
  const Icon = iconFor(item.icon);
  const link = (
    <Link
      to={item.to}
      activeOptions={{ exact: item.to === '/' }}
      {...litWhen(item === here)}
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
  here,
}: {
  here?: NavEntry;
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
        {open
          ? group.items.map((i) => <Item key={i.to} item={i} collapsed={false} here={here} />)
          : null}
      </div>
    </div>
  );
}

/** The desktop menu: Home and Calendar, then foldable groups. Phones have `PhoneMenu`. */
export function Sidebar({ schoolName, core, groups, collapsed, onToggleCollapsed, user }: Props) {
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
        {/* A group of one keeps its heading too, so no page hangs on its own (#77). */}
        {groups.map((g) =>
          collapsed ? (
            g.items.map((i) => <Item key={i.to} item={i} collapsed={collapsed} here={here} />)
          ) : (
            <Group
              key={g.label}
              group={g}
              here={here}
              open={isOpen(g.label)}
              onToggle={() => setFolds((f) => ({ ...f, [g.label]: !isOpen(g.label) }))}
            />
          ),
        )}
      </div>
      {user ? <Me user={user} collapsed={collapsed} /> : null}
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

/** The person signed in: their profile has their own pages, theme, password and sign out. */
function Me({
  user,
  collapsed,
}: {
  user: { name: string; roles: readonly string[] };
  collapsed: boolean;
}) {
  const roles = user.roles.map((r) => t(roleLabel(r))).join(', ');
  const link = (
    <Link
      to="/profile"
      className={cn(
        'flex min-h-12 items-center gap-2.5 rounded-[var(--radius-input)] px-2 text-sm transition-colors hover:bg-surface-2',
        'data-[status=active]:bg-nav-active data-[status=active]:text-nav-active-text',
        collapsed && 'justify-center px-0',
      )}
    >
      <Avatar name={user.name} className="size-8 shrink-0" />
      {collapsed ? (
        <span className="sr-only">
          {t('Your profile')}: {user.name}
        </span>
      ) : (
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="truncate font-medium">{user.name}</span>
          <span className="truncate text-xs text-muted">{roles}</span>
        </span>
      )}
    </Link>
  );
  return (
    <div className="border-t border-border pt-2">
      {collapsed ? (
        <Tooltip side="right" content={user.name}>
          {link}
        </Tooltip>
      ) : (
        link
      )}
    </div>
  );
}
