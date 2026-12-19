import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import { AppError } from '../../../platform/errors/index.js';
import { settingsRepo } from '../repo/settings.repo.js';
import { ensureSchoolProfile } from './settings.service.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** PDFs embed PNG and JPG only. */
export const embeddable = (b: Buffer) =>
  (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || b.subarray(0, 8).equals(PNG);

const logoId = async (ctx: PlatformContext) =>
  (await settingsRepo.findProfile(ctx.db))?.logoFileId ?? null;

/** A short-lived link to the school's logo, or null. */
export async function schoolLogoUrl(ctx: PlatformContext) {
  const id = await logoId(ctx);
  return id ? ctx.files.link(id) : null;
}

/** The logo's bytes for a PDF. A missing file never stops a document: it prints without a logo. */
export async function schoolLogo(ctx: PlatformContext): Promise<Buffer | null> {
  const id = await logoId(ctx);
  if (!id) return null;
  try {
    const f = await ctx.files.read(id);
    return f && embeddable(f.data) ? f.data : null;
  } catch {
    return null;
  }
}

/** Sets the logo every document prints (PNG / JPG up to 2 MB), or removes it with null. */
export async function setSchoolLogo(
  ctx: PlatformContext,
  body: { fileName: string; file: string } | null,
  meta: AuditRequestMeta,
) {
  const data = body ? Buffer.from(body.file, 'base64') : null;
  if (data?.length && !embeddable(data))
    throw new AppError('VALIDATION_ERROR', 400, 'Use a PNG or JPG image.', {
      errors: [{ path: 'file', message: 'Use a PNG or JPG image.' }],
    });
  await ensureSchoolProfile(ctx.db, ctx.config.SCHOOL_NAME);
  await ctx.db.$transaction(async (tx) => {
    const profile = (await settingsRepo.findProfile(tx))!;
    if (!body && !profile.logoFileId) return;
    const file = body
      ? await ctx.files.store(tx, {
          data: data!,
          fileName: body.fileName,
          kind: 'image',
          ownerType: 'school_profile',
          ownerId: profile.id,
          actorId: meta.actorId,
        })
      : null;
    if (profile.logoFileId) await ctx.files.remove(tx, profile.logoFileId);
    await settingsRepo.setLogo(tx, file?.id ?? null, meta.actorId);
    await ctx.audit.record(tx, meta, {
      action: file ? 'settings.logo.set' : 'settings.logo.remove',
      entity: 'school_profile',
      entityId: profile.id,
      ...(file ? { after: { fileId: file.id, size: file.size } } : {}),
    });
  });
  ctx.sse.broadcast('settings.changed', {});
}
