import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { apiUrl } from './address';
import { getAccessToken, refreshSession, withAuth } from './api';
import { bootstrapKey } from './bootstrap';

export type LiveStatus = 'connecting' | 'live' | 'offline';

/**
 * SSE over fetch() (EventSource can't send the bearer header). On `modules.changed`
 * the nav, routes and module list rebuild without a reload (MODULES.md §3).
 */
export function useLiveUpdates(): LiveStatus {
  const qc = useQueryClient();
  const [status, setStatus] = useState<LiveStatus>('connecting');

  useEffect(() => {
    let stopped = false;
    let ctrl: AbortController | null = null;
    let attempt = 0;

    const handle = (event: string) => {
      if (event === 'modules.changed') {
        void qc.invalidateQueries({ queryKey: bootstrapKey });
        void qc.invalidateQueries({ queryKey: ['modules'] });
        void qc.invalidateQueries({ queryKey: ['audit'] });
      }
      if (event === 'staff.changed') {
        void qc.invalidateQueries({ queryKey: ['staff'] });
        void qc.invalidateQueries({ queryKey: ['audit'] });
      }
      if (event === 'students.changed') {
        void qc.invalidateQueries({ queryKey: ['students'] });
        void qc.invalidateQueries({ queryKey: ['audit'] });
      }
      if (event === 'notification') {
        void qc.invalidateQueries({ queryKey: ['notifications'] });
      }
      if (event === 'communication.changed') {
        void qc.invalidateQueries({ queryKey: ['notices'] });
        void qc.invalidateQueries({ queryKey: ['audit'] });
      }
      if (event === 'exams.changed') {
        void qc.invalidateQueries({ queryKey: ['exams'] });
        // Published date sheets show among the events.
        void qc.invalidateQueries({ queryKey: ['events'] });
        void qc.invalidateQueries({ queryKey: ['audit'] });
      }
      if (event === 'timetable.changed') {
        void qc.invalidateQueries({ queryKey: ['timetable'] });
        void qc.invalidateQueries({ queryKey: ['audit'] });
      }
      if (event === 'events.changed') {
        void qc.invalidateQueries({ queryKey: ['events'] });
        void qc.invalidateQueries({ queryKey: ['audit'] });
      }
      if (event === 'fees.changed') {
        void qc.invalidateQueries({ queryKey: ['fees'] });
        void qc.invalidateQueries({ queryKey: ['audit'] });
      }
      if (event === 'attendance.changed') {
        void qc.invalidateQueries({ queryKey: ['attendance'] });
      }
      if (event === 'academics.changed') {
        void qc.invalidateQueries({ queryKey: ['academics'] });
        void qc.invalidateQueries({ queryKey: ['audit'] });
      }
      if (event === 'settings.changed') {
        void qc.invalidateQueries({ queryKey: bootstrapKey });
        void qc.invalidateQueries({ queryKey: ['settings'] });
        void qc.invalidateQueries({ queryKey: ['audit'] });
      }
    };

    const connect = async () => {
      while (!stopped) {
        ctrl = new AbortController();
        try {
          const res = await fetch(
            withAuth(
              new Request(apiUrl('/api/v1/stream'), {
                headers: { Accept: 'text/event-stream' },
                signal: ctrl.signal,
              }),
            ),
          );
          if (res.status === 401) {
            await refreshSession();
            if (!getAccessToken()) return;
            continue;
          }
          if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);
          setStatus('live');
          attempt = 0;
          const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
          let buf = '';
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += value;
            let idx: number;
            while ((idx = buf.indexOf('\n\n')) >= 0) {
              const frame = buf.slice(0, idx);
              buf = buf.slice(idx + 2);
              const ev = /^event: (.+)$/m.exec(frame)?.[1];
              if (ev) handle(ev);
            }
          }
        } catch {
          if (stopped) return;
        }
        setStatus('offline');
        attempt += 1;
        await new Promise((r) => setTimeout(r, Math.min(30_000, 1000 * 2 ** attempt)));
        // Catch up on anything missed while disconnected.
        void qc.invalidateQueries({ queryKey: bootstrapKey });
      }
    };
    void connect();
    return () => {
      stopped = true;
      ctrl?.abort();
    };
  }, [qc]);

  return status;
}
