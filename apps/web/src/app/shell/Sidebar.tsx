import { t } from '../../lib/i18n';
import { Link } from '@tanstack/react-router';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { cn, Kbd, Logo, Tooltip } from '@usms/ui';
import { iconFor } from '../../lib/icons';
import type { NavEntry } from './nav';

interface Props {
  schoolName: string;
  core: NavEntry[];
  modules: NavEntry[];
  admin: NavEntry[];
  collapsed: boolean;
  onToggleCollapsed?: () => void;
  onNavigate?: () => void;
}

function Item({
  item,
  collapsed,
  onNavigate,
}: {
  item: NavEntry;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const Icon = iconFor(item.icon);
  const link = (
    <Link
      to={item.to}
      onClick={onNavigate}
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
  label,
  items,
  collapsed,
  onNavigate,
}: {
  label?: string;
  items: NavEntry[];
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  if (!items.length) return null;
  return (
    <div className="flex flex-col gap-0.5">
      {label && !collapsed ? (
        <p className="px-2.5 pb-1.5 pt-5 text-xs font-medium text-muted">{label}</p>
      ) : null}
      {label && collapsed ? <div className="mx-3 my-3 h-px bg-border" /> : null}
      {items.map((i) => (
        <div key={i.to} className={i.moduleKey ? 'animate-rise' : undefined}>
          <Item item={i} collapsed={collapsed} onNavigate={onNavigate} />
        </div>
      ))}
    </div>
  );
}

export function Sidebar({
  schoolName,
  core,
  modules,
  admin,
  collapsed,
  onToggleCollapsed,
  onNavigate,
}: Props) {
  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-2 p-3">
      <div
        className={cn('flex h-10 items-center gap-2.5 px-1.5', collapsed && 'justify-center px-0')}
      >
        <Logo className="size-7 shrink-0" />
        {!collapsed ? (
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold tracking-[-0.01em]">{schoolName}</p>
            <p className="text-xs text-muted">Gurukul USMS</p>
          </div>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col overflow-y-auto">
        <Group items={core} collapsed={collapsed} onNavigate={onNavigate} />
        <Group label={t('Modules')} items={modules} collapsed={collapsed} onNavigate={onNavigate} />
        <Group label="Admin" items={admin} collapsed={collapsed} onNavigate={onNavigate} />
      </div>
      {onToggleCollapsed ? (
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
            {collapsed ? (
              <PanelLeftOpen className="size-4" />
            ) : (
              <PanelLeftClose className="size-4" />
            )}
            {!collapsed ? 'Collapse' : null}
          </button>
        </Tooltip>
      ) : null}
    </nav>
  );
}
