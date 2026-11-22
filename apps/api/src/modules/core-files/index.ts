// Public API of core.files. Modules use ctx.files (store / link / remove).
export { createFiles, type Files } from './services/files.service.js';
export type { FileKind } from './services/sniff.js';
