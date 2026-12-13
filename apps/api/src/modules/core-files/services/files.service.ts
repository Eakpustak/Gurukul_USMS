import { createHash, randomBytes } from 'node:crypto';
import type { PlatformContext, Tx } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { filesRepo } from '../repo/files.repo.js';
import { createSigner } from './signing.js';
import { KINDS, sniff, type FileKind } from './sniff.js';
import { LocalStorage, type StorageDriver } from './storage.js';
import { tenant } from '../../../platform/tenant.js';

const LIMITS: Record<FileKind, number> = { image: 2 * 1024 * 1024, document: 5 * 1024 * 1024 };
/** The most any caller may raise a limit to with `maxBytes` (library files, rule 3). */
const MAX_BYTES = 20 * 1024 * 1024;

/** Optional malware scan hook (SECURITY.md). Plug ClamAV or a cloud scanner in here. */
export type Scanner = (data: Buffer) => Promise<{ clean: boolean }>;
const noScan: Scanner = async () => ({ clean: true });

export function createFiles(ctx: PlatformContext, driver?: StorageDriver, scan: Scanner = noScan) {
  const storage = driver ?? new LocalStorage(ctx.config.FILES_DIR);
  const signer = createSigner(ctx.config.JWT_SECRET);

  return {
    storage,
    signer,

    /**
     * Validates and stores a file for a record. Writes bytes first, then the row; if the
     * transaction later rolls back, the orphan blob is harmless (unreferenced, random key).
     */
    async store(
      db: PlatformContext['db'] | Tx,
      input: {
        data: Buffer;
        fileName: string;
        kind: FileKind;
        ownerType: string;
        ownerId: string;
        actorId: string | null;
        /** A different size cap for this use (homework 10 MB, library 20 MB), at most 20 MB. */
        maxBytes?: number;
      },
    ) {
      if (input.data.length === 0)
        throw new AppError('VALIDATION_ERROR', 400, 'The file is empty.');
      const limit = Math.min(input.maxBytes ?? LIMITS[input.kind], MAX_BYTES);
      if (input.data.length > limit) {
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          `The file is larger than ${Math.round((limit / 1024 / 1024) * 10) / 10} MB.`,
        );
      }
      const mime = sniff(input.data);
      if (!mime || !(KINDS[input.kind] as readonly string[]).includes(mime)) {
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          input.kind === 'image' ? 'Use a JPG, PNG or WebP image.' : 'Use a PDF, JPG or PNG file.',
        );
      }
      if (!(await scan(input.data)).clean) {
        throw new AppError('VALIDATION_ERROR', 400, 'This file was blocked by the virus scanner.');
      }
      const key = randomBytes(16).toString('hex');
      await storage.put(key, input.data);
      return filesRepo.create(db, {
        key,
        originalName: input.fileName.replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 120) || 'file',
        mime,
        size: input.data.length,
        sha256: createHash('sha256').update(input.data).digest('hex'),
        ownerType: input.ownerType,
        ownerId: input.ownerId,
        createdBy: input.actorId,
      });
    },

    /** Marks a file deleted (bytes are kept for audit/recovery; a cleanup job can purge later). */
    async remove(db: PlatformContext['db'] | Tx, id: string) {
      await filesRepo.softDelete(db, id);
    },

    /**
     * Erases files for good when their personal data must go (e.g. visitors' photos after a
     * year): rows marked deleted with the name dropped, then the bytes removed. Call after the
     * caller's transaction commits so a rollback never leaves rows pointing at missing bytes.
     */
    async erase(db: PlatformContext['db'] | Tx, ids: string[]) {
      if (!ids.length) return 0;
      const rows = await filesRepo.keysOf(db, ids);
      await filesRepo.markErased(db, ids);
      for (const r of rows) await storage.remove(r.key);
      return rows.length;
    },

    /** Erases stored bytes for good (a deleted school's purge, ADR-025). Missing keys are fine. */
    async removeKeys(keys: string[]) {
      for (const key of keys) await storage.remove(key);
    },

    /** A short-lived link the browser can use directly. */
    link(id: string, download = false) {
      return signer.url(tenant.requireSchoolId(), id, { download });
    },

    /** The current school's file and its bytes (server-side use, e.g. images in a PDF). */
    async read(id: string) {
      const row = await filesRepo.find(ctx.db, id);
      if (!row) return null;
      return { row, data: await storage.get(row.key) };
    },

    /** Called without a session: the verified signature names the school to read from. */
    async open(school: string, id: string, exp: number, sig: string, dl: boolean) {
      if (!signer.verify(school, id, exp, sig, dl)) throw errors.notFound('File');
      const row = await tenant.run(school, () => filesRepo.find(ctx.db, id));
      if (!row) throw errors.notFound('File');
      return { row, data: await storage.get(row.key) };
    },
  };
}
export type Files = ReturnType<typeof createFiles>;
