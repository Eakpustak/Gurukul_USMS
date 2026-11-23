import type { ServerResponse } from 'node:http';
import { tenant } from '../tenant.js';

interface Client {
  userId: string;
  schoolId: string;
  res: ServerResponse;
}

/** Server-sent events fan-out (ARCHITECTURE §5.6). In-process; NOTIFY covers other instances. */
export class SseHub {
  private clients = new Set<Client>();
  private seq = 0;
  private heartbeat: NodeJS.Timeout | null = null;

  add(userId: string, schoolId: string, res: ServerResponse): () => void {
    const client = { userId, schoolId, res };
    this.clients.add(client);
    this.ensureHeartbeat();
    return () => this.clients.delete(client);
  }

  /**
   * Sends to the clients of the current school (ADR-020). Outside a school (platform code,
   * e.g. a module reload from another instance) it goes to everyone, so keep such payloads
   * free of school data.
   */
  broadcast(event: string, data: unknown, filter?: (userId: string) => boolean): void {
    const id = ++this.seq;
    const frame = `id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    const school = tenant.schoolId();
    for (const c of this.clients) {
      if (school && c.schoolId !== school) continue;
      if (filter && !filter(c.userId)) continue;
      c.res.write(frame);
    }
  }

  size(): number {
    return this.clients.size;
  }

  close(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const c of this.clients) c.res.end();
    this.clients.clear();
  }

  private ensureHeartbeat() {
    if (this.heartbeat) return;
    this.heartbeat = setInterval(() => {
      for (const c of this.clients) c.res.write(': ping\n\n');
    }, 25_000);
    this.heartbeat.unref();
  }
}
