/**
 * src/utils/snapshots.js
 * ----------------------
 * File snapshots taken right before the agent mutates the workspace, so the
 * diff card can offer a 1-click restore.
 *
 * Layout (git-ignored):
 *   backend/data/snapshots/<snapshotId>.json  — metadata
 *   backend/data/snapshots/<snapshotId>.bak   — previous content (if the file existed)
 *
 * snapshotId is always a server-generated UUID; restore input is checked
 * against a strict UUID pattern so it can never be used for traversal.
 */

import crypto from 'crypto';
import fs     from 'fs';
import path   from 'path';
import { fileURLToPath } from 'url';
import { validatePath } from '../guardrails/enforcer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const BACKEND_ROOT  = path.resolve(__dirname, '..', '..');
export const SNAPSHOTS_DIR = path.join(BACKEND_ROOT, 'data', 'snapshots');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function ensureSnapshotsDir() {
  fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
  return SNAPSHOTS_DIR;
}

const metaFile = (id) => path.join(SNAPSHOTS_DIR, `${id}.json`);
const bakFile  = (id) => path.join(SNAPSHOTS_DIR, `${id}.bak`);

/**
 * Record the pre-write state of a file.
 *
 * @param {{ projectRoot: string, relativePath: string, existedBefore: boolean, previousContent?: string }} input
 * @returns {Promise<{ snapshotId: string, relativePath: string, projectRoot: string, existedBefore: boolean, createdAt: string }>}
 */
export async function createSnapshot({ projectRoot, relativePath, existedBefore, previousContent }) {
  ensureSnapshotsDir();

  const snapshotId = crypto.randomUUID();
  const meta = {
    snapshotId,
    relativePath,
    projectRoot,
    existedBefore: Boolean(existedBefore),
    createdAt    : new Date().toISOString(),
  };

  if (meta.existedBefore) {
    await fs.promises.writeFile(bakFile(snapshotId), previousContent ?? '', 'utf8');
  }
  await fs.promises.writeFile(metaFile(snapshotId), JSON.stringify(meta, null, 2), 'utf8');

  return meta;
}

/** Read metadata for one snapshot, or null when the id is invalid/missing. */
export async function readSnapshotMeta(snapshotId) {
  if (typeof snapshotId !== 'string' || !UUID_RE.test(snapshotId)) return null;
  try {
    return JSON.parse(await fs.promises.readFile(metaFile(snapshotId), 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Undo the change a snapshot was taken for.
 *
 * Path confinement runs again here: a snapshot written under another workspace,
 * or a relativePath that now escapes it, is refused.
 */
export async function restoreSnapshot(snapshotId) {
  const meta = await readSnapshotMeta(snapshotId);
  if (!meta) return { error: 'Snapshot tidak ditemukan atau snapshotId tidak valid.' };

  const { valid, resolvedPath, error: pathError } = validatePath(meta.relativePath, meta.projectRoot);
  if (!valid) return { error: `Snapshot ditolak: ${pathError}` };

  try {
    if (meta.existedBefore) {
      const original = await fs.promises.readFile(bakFile(snapshotId), 'utf8');
      await fs.promises.mkdir(path.dirname(resolvedPath), { recursive: true });
      await fs.promises.writeFile(resolvedPath, original, 'utf8');
      return { ok: true, restoredPath: meta.relativePath, action: 'restored' };
    }

    // The file did not exist before the agent created it: restoring means removing it.
    await fs.promises.rm(resolvedPath, { force: true });
    return { ok: true, restoredPath: meta.relativePath, action: 'deleted' };
  } catch (err) {
    return { error: `Gagal memulihkan: ${err.message}` };
  }
}