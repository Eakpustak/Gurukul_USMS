// Public API of library — the ONLY file other modules may import (MODULES.md §5).
import type { HomeworkResource, LibraryCategory } from '@usms/shared';
import type { Tx } from '../../platform/context.js';
import type { Db } from '../../platform/db/index.js';
import type { Files } from '../core-files/index.js';
import { libraryRepo } from './repo/library.repo.js';

type Q = Db | Tx;

/**
 * A published resource that can be linked from elsewhere (homework), or null: missing, a draft,
 * or archived. Callers check the year and their own permissions.
 */
export async function linkableResource(db: Q, id: string) {
  const [r] = await libraryRepo.byIds(db, [id]);
  if (!r || r.status !== 'published') return null;
  return { id: r.id, academicYearId: r.academicYearId, title: r.title };
}

/**
 * Linked resources as cards with short-lived links, in the order of `ids` (unknown ids skipped).
 * Parents (`forParent`) get published ones only, without a download link when view only; staff
 * also get archived ones marked unavailable (so they can unlink them). Drafts are never shown.
 */
export async function linkedResources(
  db: Q,
  files: Files,
  ids: string[],
  forParent: boolean,
): Promise<HomeworkResource[]> {
  if (!ids.length) return [];
  const byId = new Map((await libraryRepo.byIds(db, ids)).map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const r = byId.get(id);
    if (!r || r.status === 'draft' || (forParent && r.status !== 'published')) return [];
    const file = r.kind === 'file' && r.fileId ? r.fileId : null;
    return [
      {
        id: r.id,
        title: r.title,
        category: r.category as LibraryCategory,
        kind: r.kind as 'file' | 'link',
        fileName: r.fileName,
        mime: r.mime,
        viewUrl: file ? files.link(file) : null,
        downloadUrl: file && !(forParent && r.viewOnly) ? files.link(file, true) : null,
        url: r.url,
        viewOnly: r.viewOnly,
        available: r.status === 'published',
      },
    ];
  });
}
