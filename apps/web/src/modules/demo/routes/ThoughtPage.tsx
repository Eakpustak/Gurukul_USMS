import { Card, ErrorState, Skeleton } from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useThought } from '../api';

export default function ThoughtPage() {
  const { data, isLoading, error, refetch } = useThought();
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-[28px] font-semibold">Thought of the day</h1>
        <p className="text-muted">
          One verse a day, the same for the whole school. A demo module for the toggle system.
        </p>
      </header>
      <Card className="relative overflow-hidden p-8 sm:p-12">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-saffron/15 blur-3xl"
        />
        {isLoading ? (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-10 w-4/5" />
            <Skeleton className="h-5 w-2/3" />
          </div>
        ) : error ? (
          <ErrorState
            detail={error.message}
            requestId={error instanceof ApiError ? error.requestId : undefined}
            onRetry={() => void refetch()}
          />
        ) : data ? (
          <figure className="relative flex flex-col gap-6">
            <blockquote
              lang="sa"
              className="font-display text-4xl font-medium leading-tight sm:text-5xl"
            >
              {data.verse}
            </blockquote>
            <figcaption className="flex flex-col gap-1 text-base">
              <span className="italic text-muted">{data.transliteration}</span>
              {data.meaning ? (
                <span>{data.meaning}</span>
              ) : (
                <span className="text-sm text-muted">
                  Turn on the “Show the English meaning” flag in Modules to see a translation.
                </span>
              )}
              <span className="mt-2 text-sm text-muted">— {data.source}</span>
            </figcaption>
          </figure>
        ) : null}
      </Card>
    </div>
  );
}
