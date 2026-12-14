import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

/**
 * Private document storage. Files are written under STORAGE_DIR with random
 * names and are only ever read back by the API after an access check; the
 * directory is never served statically. Swap this for an object store with
 * server-side encryption in production (see docs/BACKEND.md); the interface
 * stays the same.
 */
export interface DocumentStorage {
  put(orgId: string, content: Buffer): Promise<string>;
  get(key: string): Promise<Buffer>;
}

export function localStorage(dir: string): DocumentStorage {
  const root = resolve(dir);
  return {
    async put(orgId, content) {
      const key = `${orgId}/${randomUUID()}`;
      await mkdir(join(root, orgId), { recursive: true });
      await writeFile(join(root, key), content, { mode: 0o600 });
      return key;
    },
    async get(key) {
      const path = resolve(root, key);
      if (!path.startsWith(root + '/')) throw new Error('Invalid storage key.');
      return readFile(path);
    },
  };
}

/** Accepted types, checked against the file's first bytes, not the name or browser-sent type. */
const SIGNATURES: { mime: string; ext: string[]; magic: number[] }[] = [
  { mime: 'application/pdf', ext: ['.pdf'], magic: [0x25, 0x50, 0x44, 0x46] },
  { mime: 'image/jpeg', ext: ['.jpg', '.jpeg'], magic: [0xff, 0xd8, 0xff] },
  { mime: 'image/png', ext: ['.png'], magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: ['.docx'], magic: [0x50, 0x4b, 0x03, 0x04] },
  { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: ['.xlsx'], magic: [0x50, 0x4b, 0x03, 0x04] },
];

/** Returns the trusted MIME type, or null when the content does not match an accepted type with that extension. */
export function detectType(name: string, content: Buffer): string | null {
  const ext = name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? '';
  const sig = SIGNATURES.find((s) => s.ext.includes(ext));
  if (!sig || content.length < sig.magic.length) return null;
  return sig.magic.every((b, i) => content[i] === b) ? sig.mime : null;
}

/** Strips path parts and control characters from a client file name. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'document';
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f"<>|]/g, '').trim().slice(0, 180);
  return clean || 'document';
}
