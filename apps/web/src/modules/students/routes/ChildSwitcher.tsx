import { t } from '../../../lib/i18n';
import { useRouterState } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { Avatar, tabKeys } from '@usms/ui';
import type { MyChildren } from '@usms/shared';

type MyChild = MyChildren['data'][number];

const KEY = 'usms.family.child';
const remembered = () => {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
};

/**
 * The child a parent is looking at, the same on the home and on a card's own page (#87):
 * `?child=…` from a notification first, then the last one chosen in this visit, then the first.
 */
export function useFamilyChild(kids: readonly MyChild[]) {
  const [picked, setPicked] = useState<string | null>(remembered);
  const { asked, visit } = useRouterState({
    select: (st) => ({
      asked: (st.location.search as { child?: string }).child,
      visit: st.location.state.__TSR_key,
    }),
    structuralSharing: true,
  });
  const pick = (id: string) => {
    setPicked(id);
    try {
      sessionStorage.setItem(KEY, id);
    } catch {
      /* private mode: kept for this page only */
    }
  };
  useEffect(() => {
    if (asked) pick(asked);
  }, [asked, visit]);
  return [kids.find((k) => k.id === picked) ?? kids[0], pick] as const;
}

/** One chip per child; only shown when there is more than one. */
export function ChildSwitcher({
  kids,
  child,
  onPick,
}: {
  kids: readonly MyChild[];
  child: MyChild;
  onPick: (id: string) => void;
}) {
  if (kids.length < 2) return null;
  return (
    <div
      role="tablist"
      onKeyDown={tabKeys}
      aria-label={t('Your children')}
      className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
    >
      {kids.map((k) => {
        const on = k.id === child.id;
        return (
          <button
            key={k.id}
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onPick(k.id)}
            className={`flex min-h-12 shrink-0 items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-4 text-sm transition-colors focus-visible:outline-none focus-visible:shadow-focus ${
              on
                ? 'border-brand bg-brand/10 font-medium text-text'
                : 'border-border text-muted hover:text-text'
            }`}
          >
            <Face name={k.name} url={k.photoUrl} className="size-9" />
            {k.firstName}
          </button>
        );
      })}
    </div>
  );
}

export function Face({
  name,
  url,
  className,
}: {
  name: string;
  url: string | null;
  className: string;
}) {
  return url ? (
    <img src={url} alt="" className={`${className} shrink-0 rounded-full object-cover`} />
  ) : (
    <Avatar name={name} className={className} />
  );
}
