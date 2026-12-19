import type { Problem } from '@usms/shared';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: Partial<Problem> & Record<string, unknown>,
  ) {
    super(problem.detail ?? problem.title ?? `Request failed (${status})`);
    this.name = 'ApiError';
  }
  get code() {
    return this.problem.code;
  }
  get requestId() {
    return this.problem.requestId;
  }
}

/** The answer's body, or an ApiError with what the server said. */
export async function readJson<T>(res: Response): Promise<T> {
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok)
    throw new ApiError(
      res.status,
      (body && typeof body === 'object' ? body : { detail: res.statusText }) as ApiError['problem'],
    );
  return body as T;
}
