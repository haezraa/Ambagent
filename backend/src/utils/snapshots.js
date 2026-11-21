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
import { getAppSettings } from '../config/appSettings.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const BACKEND_ROOT  = path.resolve(__dirname, '..', '..');
export const SNAPSHOTS_DIR = path.join(BACKEND_ROOT, 'data', 'snapshots');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DAY_MS = 24 * 60 * 60 * 1000;

export const SNAPSHOT_TTL_DAYS  = 7;   // override with SNAPSHOT_TTL_DAYS
export const SNAPSHOT_MAX_COUNT = 200;
const CLEANUP_THROTTLE_MS = 6 * 60 * 60 * 1000; // sweep at most once per 6 h

let lastCleanupAt = 0;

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
  throttledCleanup();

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

// ── Auto-cleanup ────────────────────────────────────────────────────────────

/** Age of one snapshot in ms: metadata `createdAt` first, `.json` mtime as fallback. */
function snapshotAgeMs(id, base, now) {
  let created = Number.NaN;
  try {
    created = Date.parse(JSON.parse(fs.readFileSync(path.join(base, `${id}.json`), 'utf8'))?.createdAt ?? '');
  } catch (_) { /* unreadable/legacy metadata → fall back to mtime */ }

  if (Number.isFinite(created)) return now - created;

  try {
    return now - fs.statSync(path.join(base, `${id}.json`)).mtimeMs;
  } catch (_) {
    return 0;
  }
}

/**
 * Delete expired / surplus snapshots.
 *
 * Only `<uuid>.json` (+ its `<uuid>.bak` when one exists) takes part — anything
 * else in the directory is left untouched, and every path is rebuilt from the
 * validated uuid instead of the directory listing, so a stray filename cannot
 * aim the sweep somewhere else.
 *
 * @param {{ maxAgeDays?: number, maxSnapshots?: number, dir?: string }} [options]
 * @returns {{ scanned: number, deletedOld: number, deletedOverflow: number, remaining: number }}
 */
export function cleanupOldSnapshots({ maxAgeDays, maxSnapshots = SNAPSHOT_MAX_COUNT, dir = SNAPSHOTS_DIR } = {}) {
  const base   = path.resolve(dir);
  const metaIn = (id) => path.join(base, `${id}.json`);
  const bakIn  = (id) => path.join(base, `${id}.bak`);
  const drop   = (id) => {
    fs.rmSync(metaIn(id), { force: true });
    fs.rmSync(bakIn(id),  { force: true });
  };

  const result = { scanned: 0, deletedOld: 0, deletedOverflow: 0, remaining: 0 };

  let names;
  try {
    names = fs.readdirSync(base);
  } catch (_) {
    return result; // No snapshot directory yet: nothing to sweep.
  }

  const configuredDays = Number(maxAgeDays ?? process.env.SNAPSHOT_TTL_DAYS ?? getAppSettings().snapshotRetentionDays);
  const ttlDays = Number.isFinite(configuredDays) && configuredDays > 0 ? configuredDays : SNAPSHOT_TTL_DAYS;
  const ttlMs   = ttlDays * DAY_MS;

  const now = Date.now();
  const keep = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const id = name.slice(0, -'.json'.length);
    if (!UUID_RE.test(id)) continue;
    if (path.dirname(metaIn(id)) !== base) continue; // paranoia: stay inside `base`
    result.scanned += 1;

    const ageMs = snapshotAgeMs(id, base, now);
    if (ageMs > ttlMs) {
      drop(id);
      result.deletedOld += 1;
    } else {
      keep.push({ id, ageMs });
    }
  }

  // Still too many: drop the oldest first until the cap holds.
  keep.sort((a, b) => b.ageMs - a.ageMs);
  while (keep.length > maxSnapshots) {
    drop(keep.shift().id);
    result.deletedOverflow += 1;
  }

  result.remaining = keep.length;
  return result;
}

/** Sweep at most once per CLEANUP_THROTTLE_MS; failures never break a snapshot write. */
function throttledCleanup() {
  const now = Date.now();
  if (now - lastCleanupAt < CLEANUP_THROTTLE_MS) return null;
  lastCleanupAt = now;
  try {
    const result = cleanupOldSnapshots();
    if (result.scanned) {
      console.log(`[Snapshots] Cleanup: ${result.scanned} dipindai, ${result.deletedOld} kedaluwarsa, ${result.deletedOverflow} kelebihan, ${result.remaining} tersisa.`);
    }
    return result;
  } catch (err) {
    console.warn(`[Snapshots] Cleanup gagal: ${err.message}`);
    return null;
  }
}

/** Throttle timestamp (test hook). */
export const cleanupThrottleAt = () => lastCleanupAt;

/** Reset the throttle so the next createSnapshot sweeps immediately (test hook). */
export function resetCleanupThrottle() {
  lastCleanupAt = 0;
}

// ── Stats & manual cleanup (Settings → Storage) ─────────────────────────────

/** List uuid snapshot ids present in `base` (never touches other files). */
function listSnapshotIds(base) {
  let names;
  try {
    names = fs.readdirSync(base);
  } catch (_) {
    return [];
  }
  return names
    .filter((n) => n.endsWith('.json') && UUID_RE.test(n.slice(0, -'.json'.length)))
    .map((n) => n.slice(0, -'.json'.length));
}

/**
 * Storage stats for the settings UI.
 * @returns {{ count: number, totalBytes: number, retentionDays: number }}
 */
export function getSnapshotStats({ dir = SNAPSHOTS_DIR } = {}) {
  const base = path.resolve(dir);
  let totalBytes = 0;
  const ids = listSnapshotIds(base);
  for (const id of ids) {
    for (const ext of ['.json', '.bak']) {
      try {
        totalBytes += fs.statSync(path.join(base, `${id}${ext}`)).size;
      } catch (_) { /* file vanished mid-scan */ }
    }
  }
  return { count: ids.length, totalBytes, retentionDays: getAppSettings().snapshotRetentionDays };
}

/**
 * Manual sweep from the settings UI (bypasses the 6 h throttle).
 * mode 'expired' → TTL from app settings (+ the usual count cap);
 * mode 'all'     → every snapshot, regardless of age.
 * @returns {{ deletedCount: number, remainingCount: number }}
 */
export function cleanupSnapshots({ mode = 'expired', dir = SNAPSHOTS_DIR } = {}) {
  const base = path.resolve(dir);
  if (mode === 'all') {
    const ids = listSnapshotIds(base);
    for (const id of ids) {
      fs.rmSync(path.join(base, `${id}.json`), { force: true });
      fs.rmSync(path.join(base, `${id}.bak`), { force: true });
    }
    lastCleanupAt = Date.now();
    return { deletedCount: ids.length, remainingCount: 0 };
  }
  if (mode !== 'expired') {
    throw new Error(`Mode cleanup tidak dikenal: "${mode}". Pilihan: expired, all.`);
  }
  const swept = cleanupOldSnapshots({ dir: base });
  lastCleanupAt = Date.now();
  return { deletedCount: swept.deletedOld + swept.deletedOverflow, remainingCount: swept.remaining };
}