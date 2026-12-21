import type { ReactNode } from 'react';
import { Logo, ThemeSwitch, cn } from '@usms/ui';

const WIDTH = { narrow: 'max-w-md', text: 'max-w-lg', form: 'max-w-2xl' } as const;

/**
 * The frame of a page anyone may open without signing in (`/apply`, `/verify`, `/pay`,
 * `/delete-account`): the logo and the theme, then one column. It keeps clear of the phone's
 * status bar and gesture bar when the Android app shows it edge to edge.
 */
export function PublicPage({
  width = 'narrow',
  className,
  children,
}: {
  width?: keyof typeof WIDTH;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <header className="flex items-center justify-between border-b border-border px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-8">
        <Logo />
        <ThemeSwitch />
      </header>
      <main
        className={cn(
          'mx-auto flex w-full flex-col gap-6 px-4 pt-8 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-10',
          WIDTH[width],
          className,
        )}
      >
        {children}
      </main>
    </div>
  );
}
