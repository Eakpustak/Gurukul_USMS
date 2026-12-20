import { defaultParseSearch } from '@tanstack/react-router';

/**
 * A path with its query ("/leave?tab=requests") as `Link` props. Module paths are registered at
 * runtime, so they aren't in the router's literal types.
 */
export function linkTo(path: string) {
  const [to = '/', query] = path.split('?');
  return { to, search: (query ? defaultParseSearch(`?${query}`) : {}) as never };
}
