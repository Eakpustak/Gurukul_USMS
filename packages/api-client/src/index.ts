import createClient, { type ClientOptions, type Middleware } from 'openapi-fetch';
import type { paths } from './schema.js';

export type { paths, components } from './schema.js';
export type { Middleware };

/** Typed client generated from apps/api/openapi.json (`pnpm openapi && pnpm gen:client`). */
export function createApiClient(options: ClientOptions = {}) {
  return createClient<paths>({ credentials: 'include', ...options });
}
export type ApiClient = ReturnType<typeof createApiClient>;
