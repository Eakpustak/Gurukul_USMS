import { Link } from '@tanstack/react-router';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { cn, DiyaMark, Kbd, Tooltip } from '@usms/ui';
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
        'group relative flex h-10 items-center gap-3 rounded-[var(--radius-input)] px-3 text-sm text-muted transition-colors',
        'hover:bg-surface-2 hover:text-text',
        'data-[status=active]:bg-surface-2 data-[status=active]:text-text',
        collapsed && 'justify-center px-0',
      )}
    >
      <span
        aria-hidden
        className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-brand opacity-0 transition-opacity group-data-[status=active]:opacity-100"
      />
      <Icon className="size-[18px] shrink-0" strokeWidth={1.75} />
      {collapsed ? (
        <span className="sr-only">{item.label}</span>
      ) : (
        <span className="truncate">{item.label}</span>
      )}
    </Link>
  );
  return collapsed ? (
    <Tooltip
      side="right"
      content={
        <>
          {item.label}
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
      {label && !collapsed ? <p className="px-3 pb-1 pt-4 text-xs text-muted/80">{label}</p> : null}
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
        className={cn('flex h-12 items-center gap-2.5 px-2', collapsed && 'justify-center px-0')}
      >
        <DiyaMark className="size-7 shrink-0" />
        {!collapsed ? (
          <div className="min-w-0 leading-tight">
            <p className="truncate font-display text-[15px] font-semibold">{schoolName}</p>
            <p className="text-xs text-muted">USMS</p>
          </div>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col overflow-y-auto">
        <Group items={core} collapsed={collapsed} onNavigate={onNavigate} />
        <Group label="Modules" items={modules} collapsed={collapsed} onNavigate={onNavigate} />
        <Group label="Admin" items={admin} collapsed={collapsed} onNavigate={onNavigate} />
      </div>
      {onToggleCollapsed ? (
        <button
          type="button"
          onClick={onToggleCollapsed}
          className={cn(
            'flex h-10 items-center gap-3 rounded-[var(--radius-input)] px-3 text-sm text-muted hover:bg-surface-2 hover:text-text',
            collapsed && 'justify-center px-0',
          )}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? (
            <PanelLeftOpen className="size-[18px]" />
          ) : (
            <PanelLeftClose className="size-[18px]" />
          )}
          {!collapsed ? 'Collapse' : null}
        </button>
      ) : null}
    </nav>
  );
}
