import { Dialog as RDialog } from 'radix-ui';
import { X } from 'lucide-react';
import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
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

const InDialog = createContext(false);

/**
 * The buttons that end a form. In a dialog they stay in view at the bottom while a long form
 * scrolls behind them; anywhere else they are a plain row.
 */
export function FormActions({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'flex flex-wrap justify-end gap-2',
        useContext(InDialog) &&
          'sticky -bottom-5 z-10 -mx-5 -mb-5 mt-auto border-t border-border bg-surface-1 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-4',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function DialogContent({ title, description, children, footer, className }: ContentProps) {
  return (
    <RDialog.Portal>
      <RDialog.Overlay className="motion-overlay fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]" />
      <Panel
        className={cn(
          // Phones: from the bottom edge, as tall as the form needs, up to the whole screen.
          'fixed inset-x-0 bottom-0 z-50 flex w-full flex-col gap-4 overflow-y-auto bg-surface-1 p-5 shadow-pop',
          'max-h-[calc(100dvh-env(safe-area-inset-top))] rounded-t-[var(--radius-dialog)] motion-dialog',
          'sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:max-h-[90dvh] sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[var(--radius-dialog)] sm:p-6',
          'focus-visible:outline-none',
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
            className="-m-2 grid size-10 shrink-0 touch:size-11 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-text"
            aria-label="Close"
          >
            <X className="size-4" />
          </RDialog.Close>
        </div>
        <InDialog.Provider value>{children}</InDialog.Provider>
        {footer ? (
          <InDialog.Provider value>
            <FormActions>{footer}</FormActions>
          </InDialog.Provider>
        ) : null}
      </Panel>
    </RDialog.Portal>
  );
}
