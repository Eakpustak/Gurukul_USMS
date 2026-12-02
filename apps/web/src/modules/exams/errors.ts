import { ApiError } from '../../lib/api';

/** API validation errors by field path, without the `body.` prefix ("papers.2.date"). */
export function fieldErrors(err: unknown): Record<string, string> {
  const list = (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
    path?: string;
    message: string;
  }>;
  return Object.fromEntries(
    list.map((x) => [
      String(x.path ?? '')
        .replace(/^\/?body[./]?/, '')
        .replaceAll('/', '.'),
      x.message,
    ]),
  );
}
