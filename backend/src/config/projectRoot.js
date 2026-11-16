/**
 * src/config/projectRoot.js
 * -------------------------
 * Single source of truth for the *default* project workspace.
 *
 * The active workspace is per-session and lives in `sessions.project_path`.
 * This module only resolves the fallback used when a session has no explicit
 * workspace yet, plus the validation helper used by the workspace API.
 */

import fs   from 'fs';
import path from 'path';

/**
 * Default workspace: PROJECT_ROOT from .env, resolved against the backend cwd.
 * Never used directly by tools — chat.js resolves the session's own path first.
 */
export function defaultProjectRoot() {
  return path.resolve(process.cwd(), process.env.PROJECT_ROOT || './dummy-project');
}

/**
 * Validate a user-supplied folder path.
 *
 * @param {string} input - Raw path from the UI (absolute or relative).
 * @returns {{ valid: true, resolved: string } | { valid: false, resolved: string|null, error: string }}
 */
export function resolveExistingDirectory(input) {
  if (!input || typeof input !== 'string' || input.trim() === '') {
    return { valid: false, resolved: null, error: 'projectPath wajib diisi dan harus berupa string.' };
  }

  let resolved;
  try {
    resolved = path.resolve(input.trim());
  } catch (_) {
    return { valid: false, resolved: null, error: `Path tidak valid: "${input}".` };
  }

  if (!fs.existsSync(resolved)) {
    return { valid: false, resolved, error: `Folder tidak ditemukan: "${resolved}".` };
  }

  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch (err) {
    return { valid: false, resolved, error: `Tidak bisa membaca "${resolved}": ${err.message}` };
  }

  if (!stat.isDirectory()) {
    return { valid: false, resolved, error: `Path bukan folder: "${resolved}".` };
  }

  return { valid: true, resolved };
}

/**
 * Canonical form of a directory path (resolves symlinks / drive-case).
 * Falls back to the plain absolute path when it cannot be resolved.
 */
export function canonicalPath(dir) {
  try {
    return fs.realpathSync(path.resolve(dir));
  } catch (_) {
    return path.resolve(dir);
  }
}
