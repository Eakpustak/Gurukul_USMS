import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

/** Where file bytes live. Local disk now; an S3-compatible driver implements the same three calls. */
export interface StorageDriver {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

/** Keys are random hex; they are split into folders so no single directory gets huge. */
export class LocalStorage implements StorageDriver {
  private readonly root: string;
  constructor(dir: string) {
    this.root = resolve(dir);
  }
  private path(key: string) {
    if (!/^[a-f0-9]{32,64}$/.test(key)) throw new Error('Invalid storage key');
    const p = resolve(join(this.root, key.slice(0, 2), key.slice(2, 4), key));
    if (!p.startsWith(this.root)) throw new Error('Invalid storage path');
    return p;
  }
  async put(key: string, data: Buffer) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    // Write then rename: a crash never leaves a half-written file under the real name.
    await writeFile(`${p}.tmp`, data, { mode: 0o600 });
    await rename(`${p}.tmp`, p);
  }
  get(key: string) {
    return readFile(this.path(key));
  }
  async remove(key: string) {
    await rm(this.path(key), { force: true });
  }
}
