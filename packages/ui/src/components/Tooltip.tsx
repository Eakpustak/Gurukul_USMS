import { Fragment, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { whenIdle } from '../lib/idle.js';

export interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
}

/**
 * Radix's tooltip and floating-ui are ~10 kB gz, so they stay off the first page (UX-022): the
 * child shows on its own until they load when the browser is idle. A tooltip only repeats the
 * name its button already has, so nothing is missing meanwhile.
 */
let Real: ComponentType<TooltipProps> | null = null;
let loading: Promise<ComponentType<TooltipProps>> | null = null;
const load = () =>
  (loading ??= import('./TooltipRadix.js').then(
    (m) => (Real = m.RadixTooltip),
    (err: unknown) => {
      loading = null;
      throw err;
    },
  ));

export function Tooltip(props: TooltipProps) {
  const [R, setR] = useState(() => Real);
  useEffect(() => {
    if (R) return;
    let live = true;
    const cancel = whenIdle(() => {
      load().then(
        (c) => live && setR(() => c),
        () => undefined,
      );
    });
    return () => {
      live = false;
      cancel();
    };
  }, [R]);
  return R ? <R {...props} /> : <Fragment>{props.children}</Fragment>;
}

/** Kept so the app's root needn't change: each tooltip brings its own provider once loaded. */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return <Fragment>{children}</Fragment>;
}
