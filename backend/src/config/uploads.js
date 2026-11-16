/**
 * src/config/uploads.js
 * ---------------------
 * Single source of truth for uploaded chat images.
 *
 * Files live on disk (backend/uploads/, git-ignored); MySQL only stores the
 * metadata ({ url, filename, mimeType }) inside raw_message. Base64 is produced
 * on the fly when building an LLM payload, so the database stays small.
 */

import fs   from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const BACKEND_ROOT = path.resolve(__dirname, '..', '..');
export const UPLOADS_DIR  = path.join(BACKEND_ROOT, 'uploads');

export const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

const EXT_BY_MIME = {
  'image/png' : '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

export function extForMime(mimeType) {
  return EXT_BY_MIME[mimeType] || null;
}

export function ensureUploadsDir() {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  return UPLOADS_DIR;
}

/**
 * Resolve a public `/uploads/<file>` URL to an absolute path inside UPLOADS_DIR.
 * Anything else (traversal, absolute paths, other routes) returns null.
 */
export function resolveUploadPath(url) {
  if (!url || typeof url !== 'string') return null;
  const match = url.match(/^\/uploads\/([A-Za-z0-9][A-Za-z0-9._-]*)$/);
  if (!match) return null;

  const absolute = path.resolve(UPLOADS_DIR, match[1]);
  const rootWithSep = UPLOADS_DIR.endsWith(path.sep) ? UPLOADS_DIR : UPLOADS_DIR + path.sep;
  if (!absolute.startsWith(rootWithSep)) return null;

  return absolute;
}

/**
 * Validate and normalise the `images` array sent by the chat UI.
 * Only URLs produced by POST /api/upload are accepted.
 *
 * @returns {{ ok: true, images: Array<{url:string,filename:string,mimeType:string}> }
 *          | { ok: false, error: string }}
 */
export function sanitizeImages(input) {
  if (input === undefined || input === null) return { ok: true, images: [] };
  if (!Array.isArray(input)) return { ok: false, error: 'images harus berupa array.' };
  if (input.length > 4) return { ok: false, error: 'Maksimal 4 gambar per pesan.' };

  const images = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'Setiap gambar harus berupa object { url, filename, mimeType }.' };
    }
    const absolute = resolveUploadPath(item.url);
    if (!absolute) {
      return { ok: false, error: `URL gambar tidak valid: "${item.url}". Hanya /uploads/<file> yang diizinkan.` };
    }
    const mimeType = typeof item.mimeType === 'string' && ALLOWED_MIME.has(item.mimeType)
      ? item.mimeType
      : (item.url.endsWith('.png') ? 'image/png' : item.url.endsWith('.webp') ? 'image/webp' : 'image/jpeg');

    images.push({
      url     : item.url,
      filename: typeof item.filename === 'string' && item.filename ? path.basename(item.filename) : path.basename(absolute),
      mimeType,
    });
  }

  return { ok: true, images };
}
