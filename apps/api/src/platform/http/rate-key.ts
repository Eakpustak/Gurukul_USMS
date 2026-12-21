import { normalizeIP } from '@fastify/rate-limit';
import type { FastifyRequest } from 'fastify';

/** The bucket for requests whose connection closed before the limiter ran. */
export const CLOSED_KEY = 'closed-connection';

/**
 * The rate limiter's key: the caller's address as the plugin's default makes it (IPv6 by /64).
 * When a browser leaves mid-request the socket has no address any more and the default threw a
 * TypeError, logged as a 500 (UX-025). Those requests share one bucket: nobody is waiting for the
 * answer, and sharing a bucket never lets anyone past their own limit.
 */
export function rateLimitKey(req: FastifyRequest): string {
  const ip = req.ip as string | undefined;
  return ip ? normalizeIP(ip, 64) : CLOSED_KEY;
}
