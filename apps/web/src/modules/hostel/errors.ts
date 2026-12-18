import { ApiError } from '../../lib/api';

/** Field messages of a 400 answer, keyed by body path. */
export const fieldErrors = (err: unknown) =>
  Object.fromEntries(
    (
      (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
        path?: string;
        message: string;
      }>
    ).map((e) => [String(e.path ?? '').replace(/^\/?body[./]?/, ''), e.message]),
  ) as Record<string, string>;
