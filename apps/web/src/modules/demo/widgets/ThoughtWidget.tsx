import { Link } from '@tanstack/react-router';
import { Skeleton } from '@usms/ui';
import { useThought } from '../api';

// Module routes are registered at runtime, so their paths aren't in the router's literal types.
const PAGE: string = '/demo';

export default function ThoughtWidget() {
  const { data, isLoading, isError } = useThought();
  if (isLoading) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-7 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    );
  }
  if (isError || !data)
    return (
      <p className="text-sm text-muted">Today's thought didn't load. It'll try again shortly.</p>
    );
  return (
    <Link
      to={PAGE}
      className="group flex h-full flex-col justify-between gap-3 rounded-lg focus-visible:outline-offset-4"
    >
      <p
        lang="sa"
        className="font-display text-2xl font-medium leading-snug text-text sm:text-[2rem]"
      >
        {data.verse}
      </p>
      <div className="flex flex-col gap-0.5 text-sm">
        <span className="italic text-muted">{data.transliteration}</span>
        {data.meaning ? <span className="text-text/90">{data.meaning}</span> : null}
        <span className="text-xs text-muted">{data.source}</span>
      </div>
    </Link>
  );
}
