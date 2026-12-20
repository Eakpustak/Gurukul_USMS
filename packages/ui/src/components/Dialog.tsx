import { Dialog as RDialog } from 'radix-ui';
import { X } from 'lucide-react';
import { useLayoutEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export const Dialog = RDialog.Root;
export const DialogTrigger = RDialog.Trigger;
export const DialogClose = RDialog.Close;

interface ContentProps {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
  /** `sheet` slides up from the bottom on mobile (DESIGN §4). */
  variant?: 'center' | 'sheet';
}

/** The open dialogs, oldest first, each with the element that gets the focus back. */
const openers: Array<{ el: HTMLElement | null }> = [];

/** What had focus when the dialog opened; for a menu item, the button of its menu. */
function openerNow(): HTMLElement | null {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || el === document.body) return null;
  const menu = el.closest('[role="menu"]');
  return menu ? document.getElementById(menu.getAttribute('aria-labelledby') ?? '') : el;
}

/**
 * Radix gives focus back to its trigger, but our dialogs are opened by state and have none, so it
 * would be lost. Mounted only while open, and read before anything inside takes focus.
 */
function Panel(props: ComponentProps<typeof RDialog.Content>) {
  const [opener] = useState(() => ({ el: openerNow() }));
  useLayoutEffect(() => {
    openers.push(opener);
    return () => void openers.splice(openers.indexOf(opener), 1);
  }, [opener]);
  return (
    <RDialog.Content
      onCloseAutoFocus={(e) => {
        // Swapped for another dialog ("Loading…" for the form): it keeps the focus and our opener.
        const next = openers.at(-1);
        if (next && next !== opener && document.activeElement?.closest('[role="dialog"]')) {
          e.preventDefault();
          if (!next.el?.isConnected) next.el = opener.el;
        } else if (opener.el?.isConnected) {
          e.preventDefault();
          opener.el.focus();
        }
      }}
      {...props}
    />
  );
}

export function DialogContent({
  title,
  description,
  children,
  footer,
  className,
  variant = 'center',
}: ContentProps) {
  return (
    <RDialog.Portal>
      <RDialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]" />
      <Panel
        className={cn(
          'fixed z-50 flex max-h-[90dvh] w-full flex-col gap-4 overflow-y-auto bg-surface-1 p-6 shadow-pop',
          'focus-visible:outline-none',
          variant === 'center' &&
            'left-1/2 top-1/2 max-w-md -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-dialog)] animate-rise',
          variant === 'sheet' &&
            'inset-x-0 bottom-0 rounded-t-[var(--radius-dialog)] animate-rise sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[var(--radius-dialog)]',
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <RDialog.Title className="font-display text-lg font-semibold">{title}</RDialog.Title>
            {description ? (
              <RDialog.Description className="text-sm text-muted">
                {description}
              </RDialog.Description>
            ) : (
              <RDialog.Description className="sr-only">{title}</RDialog.Description>
            )}
          </div>
          <RDialog.Close
            className="-m-2 grid size-10 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-text"
            aria-label="Close"
          >
            <X className="size-4" />
          </RDialog.Close>
        </div>
        {children}
        {footer ? (
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {footer}
          </div>
        ) : null}
      </Panel>
    </RDialog.Portal>
  );
}
