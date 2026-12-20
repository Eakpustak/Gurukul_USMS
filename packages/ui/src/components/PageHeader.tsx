import type { ReactNode } from 'react';

/**
 * The top of every page (DESIGN §4): an optional way back, the title, one line about the page,
 * and what can be done here. The page itself adds no padding: the shell gives the edges.
 */
export function PageHeader({
  title,
  back,
  actions,
  children,
}: {
  title: ReactNode;
  back?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex min-w-0 max-w-2xl flex-col gap-1">
        {back}
        <h1 className="text-[2rem] font-semibold leading-tight">{title}</h1>
        {children ? <div className="text-sm text-muted">{children}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
