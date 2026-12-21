import { Tooltip as RTooltip } from 'radix-ui';
import type { TooltipProps } from './Tooltip.js';

/** The real tooltip, loaded by Tooltip when the browser is idle. Its own provider: see Tooltip. */
export function RadixTooltip({ content, children, side = 'top' }: TooltipProps) {
  return (
    <RTooltip.Provider delayDuration={250}>
      <RTooltip.Root>
        <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
        <RTooltip.Portal>
          <RTooltip.Content
            side={side}
            sideOffset={6}
            className="z-50 flex items-center gap-2 rounded-md border border-border bg-surface-1 px-2 py-1 text-xs text-text shadow-pop"
          >
            {content}
          </RTooltip.Content>
        </RTooltip.Portal>
      </RTooltip.Root>
    </RTooltip.Provider>
  );
}
