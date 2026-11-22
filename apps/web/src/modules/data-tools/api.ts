import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ImportCreate } from '@usms/shared';
import { api, getAccessToken, refreshSession, unwrap } from '../../lib/api';

export const importsKey = ['data', 'imports'] as const;

export function useImports() {
  return useQuery({
    queryKey: importsKey,
    queryFn: () => unwrap(api.GET('/api/v1/data/imports')),
  });
}

export function useImport(id: string | undefined) {
  return useQuery({
    queryKey: [...importsKey, id],
    enabled: Boolean(id),
    queryFn: () => unwrap(api.GET('/api/v1/data/imports/{id}', { params: { path: { id: id! } } })),
  });
}

function useWrite<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: importsKey });
      void qc.invalidateQueries({ queryKey: ['students'] });
      void qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

export const useUpload = () =>
  useWrite((body: ImportCreate) => unwrap(api.POST('/api/v1/data/imports', { body })));

export const useCommit = () =>
  useWrite(({ id, idempotencyKey }: { id: string; idempotencyKey: string }) =>
    unwrap(
      api.POST('/api/v1/data/imports/{id}/commit', {
        params: { path: { id } },
        body: { idempotencyKey },
      }),
    ),
  );

export const useCancel = () =>
  useWrite((id: string) =>
    unwrap(api.POST('/api/v1/data/imports/{id}/cancel', { params: { path: { id } } })),
  );

/** Authenticated file download (the token lives in memory, so a plain <a href> can't send it). */
export async function download(path: string, fallbackName: string) {
  const get = () => fetch(path, { headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } });
  let res = await get();
  if (res.status === 401) {
    await refreshSession();
    res = await get();
  }
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const name =
    /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** File → base64 (without the data: prefix). */
export const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(new Error("The file couldn't be read."));
    r.readAsDataURL(file);
  });
