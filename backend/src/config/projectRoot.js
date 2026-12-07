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
import { fileURLToPath } from 'url';

const __dirname  = path.dirname(fileURLToPath(import.meta.url));
// <repo>/backend — the folder `npm start` runs from. Relative PROJECT_ROOT
// values in .env are resolved against it, not against whatever cwd a launcher
// happens to have.
export const BACKEND_DIR = path.resolve(__dirname, '..', '..');
export const REPO_ROOT   = path.resolve(BACKEND_DIR, '..');
/** Parent of the repo — the default coding workspace (C:\Project here). */
export const PARENT_OF_REPO = path.resolve(BACKEND_DIR, '..', '..');

/**
 * Default workspace for new chats.
 *
 * 1. PROJECT_ROOT from .env when set and the folder exists.
 * 2. Otherwise the folder that contains the repo (C:\Project), so new chats
 *    start in the user's project area instead of the bundled dummy-project.
 * 3. If that is missing, the repo itself, then the cwd.
 *
 * Never used directly by tools — chat.js resolves the session's own path first.
 */
export function defaultProjectRoot() {
  const configured = (process.env.PROJECT_ROOT || '').trim();
  if (configured) {
    const resolved = path.resolve(BACKEND_DIR, configured);
    if (fs.existsSync(resolved)) return resolved;
    console.warn(`[Workspace] PROJECT_ROOT "${configured}" tidak ditemukan — memakai folder default.`);
  }

  const candidates = [PARENT_OF_REPO, REPO_ROOT, process.cwd()];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) return candidate;
    } catch (_) { /* keep looking */ }
  }
  return path.resolve(process.cwd());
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
