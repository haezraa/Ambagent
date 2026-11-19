/**
 * src/routes/workspace.js
 * -----------------------
 * Per-session workspace management.
 *
 *   GET   /api/fs/browse?path=...      — folder browser for the UI
 *   GET   /api/fs/files?...            — flat file list for the @ mention picker
 *   PATCH /api/sessions/:id/workspace  — set the session's project folder
 *
 * The browser cannot read absolute local paths, so all folder discovery goes
 * through `/api/fs/browse`. Every path is validated server-side before it is
 * stored; the agent's guardrails then confine all tool calls to that folder.
 */

import express from 'express';
import fs      from 'fs';
import path    from 'path';
import { getSession, updateSessionWorkspace } from '../db/queries.js';
import { defaultProjectRoot, resolveExistingDirectory, canonicalPath } from '../config/projectRoot.js';
import { restoreSnapshot } from '../utils/snapshots.js';

export const workspaceRouter = express.Router();

// Folders that are never worth offering in an @ mention and are expensive to walk.
const IGNORED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', 'uploads', '__pycache__',
]);

const MAX_FILES = 250;
const MAX_MATCHES = 1000;    // cap before sorting so a huge tree cannot exhaust memory
const MAX_SCANNED = 20000;   // hard stop for pathological directory trees

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Existing drive roots on Windows (empty array on POSIX). */
function listRoots() {
  if (process.platform !== 'win32') return [];
  return 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    .split('')
    .map((letter) => `${letter}:\\`)
    .filter((drive) => {
      try { return fs.existsSync(drive); } catch (_) { return false; }
    });
}

/**
 * Walk `root` and return workspace-relative file paths (forward slashes).
 * Directories in IGNORED_DIRS are skipped entirely; `query` is matched
 * case-insensitively against the relative path.
 */
async function collectWorkspaceFiles(root, query) {
  const matches = [];
  const stack = [root];
  let scanned = 0;

  while (stack.length > 0 && matches.length < MAX_MATCHES && scanned < MAX_SCANNED) {
    const dir = stack.pop();

    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (_) {
      continue;   // unreadable directory (permissions) — skip it
    }

    for (const entry of entries) {
      if (matches.length >= MAX_MATCHES || ++scanned > MAX_SCANNED) break;

      const full = path.join(dir, entry.name);

      let isDir = entry.isDirectory();
      if (entry.isSymbolicLink()) {
        try { isDir = fs.statSync(full).isDirectory(); } catch (_) { continue; }
      }

      if (isDir) {
        if (!IGNORED_DIRS.has(entry.name)) stack.push(full);
        continue;
      }
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;

      const rel = path.relative(root, full).replace(/\\/g, '/');
      if (query && !rel.toLowerCase().includes(query)) continue;
      matches.push(rel);
    }
  }

  matches.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  return matches.slice(0, MAX_FILES);
}

/**
 * The workspace a request should scan: an explicit draft path wins, then the
 * session's stored folder, then the configured default.
 */
async function resolveWorkspaceRoot({ sessionId, projectPath }) {
  if (projectPath) {
    const check = resolveExistingDirectory(projectPath);
    if (check.valid) return canonicalPath(check.resolved);
  }

  if (sessionId) {
    const session = await getSession(sessionId);
    const stored = session?.project_path;
    if (stored) {
      const check = resolveExistingDirectory(stored);
      if (check.valid) return canonicalPath(check.resolved);
    }
  }

  return defaultProjectRoot();
}

// ── GET /api/fs/browse ────────────────────────────────────────────────────────

workspaceRouter.get('/fs/browse', (req, res) => {
  const raw = typeof req.query.path === 'string' ? req.query.path.trim() : '';

  // Empty path → start at the configured default project root.
  const target = raw === '' ? defaultProjectRoot() : path.resolve(raw);

  let stat;
  try {
    stat = fs.statSync(target);
  } catch (_) {
    return res.status(400).json({ error: `Folder tidak ditemukan: "${target}".`, currentPath: null });
  }
  if (!stat.isDirectory()) {
    return res.status(400).json({ error: `Path bukan folder: "${target}".`, currentPath: null });
  }

  let entries;
  try {
    entries = fs.readdirSync(target, { withFileTypes: true });
  } catch (err) {
    return res.status(403).json({
      error: `Tidak bisa membaca folder "${target}": ${err.message}`,
      currentPath: target,
    });
  }

  const directories = entries
    .filter((entry) => {
      if (entry.isDirectory()) return true;
      // Follow symlinks/junctions only if they point at a directory.
      if (entry.isSymbolicLink()) {
        try { return fs.statSync(path.join(target, entry.name)).isDirectory(); } catch (_) { return false; }
      }
      return false;
    })
    .map((entry) => ({
      name: path.join(target, entry.name),
      label: entry.name,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));

  const parent = path.dirname(target);
  const isRoot = parent === target;

  return res.json({
    currentPath: target,
    parentPath: isRoot ? null : parent,
    directories,
    roots: listRoots(),
  });
});

// ── GET /api/fs/files ─────────────────────────────────────────────────────────
//
// Flat, filterable file list backing the `@` mention picker in the chat input.
// Query: ?sessionId=... | ?projectPath=... (draft mode) | ?q=... (filter)

workspaceRouter.get('/fs/files', async (req, res) => {
  const sessionId   = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
  const projectPath = typeof req.query.projectPath === 'string' ? req.query.projectPath.trim() : '';
  const q           = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

  if (q.length > 128) {
    return res.status(400).json({ error: 'Query pencarian terlalu panjang.' });
  }

  try {
    const root = await resolveWorkspaceRoot({ sessionId, projectPath });
    const files = await collectWorkspaceFiles(root, q);
    return res.json({ root, files, truncated: files.length >= MAX_FILES });
  } catch (err) {
    console.error('[FsFiles] scan failed:', err.message);
    return res.status(500).json({ error: `Gagal memindai workspace: ${err.message}` });
  }
});

// ── POST /api/fs/restore — undo one snapshot (1-click restore on a diff card) ─

workspaceRouter.post('/fs/restore', async (req, res) => {
  const { snapshotId } = req.body ?? {};
  if (!snapshotId || typeof snapshotId !== 'string') {
    return res.status(400).json({ error: 'snapshotId wajib diisi.' });
  }

  const out = await restoreSnapshot(snapshotId);
  if (out.error) return res.status(400).json({ error: out.error });

  return res.json(out);
});

// ── PATCH /api/sessions/:id/workspace ─────────────────────────────────────────

workspaceRouter.patch('/sessions/:id/workspace', async (req, res) => {
  const { projectPath } = req.body ?? {};

  // 1. Validate the folder before touching the database.
  const check = resolveExistingDirectory(projectPath);
  if (!check.valid) {
    return res.status(400).json({ error: check.error });
  }

  // 2. Session must exist.
  let session;
  try {
    session = await getSession(req.params.id);
  } catch (err) {
    return res.status(500).json({ error: `Database error: ${err.message}` });
  }
  if (!session) {
    return res.status(404).json({ error: `Session "${req.params.id}" tidak ditemukan.` });
  }

  // 3. Persist the canonical absolute path.
  const absolutePath = canonicalPath(check.resolved);
  try {
    await updateSessionWorkspace(req.params.id, absolutePath);
  } catch (err) {
    return res.status(500).json({ error: `Gagal menyimpan workspace: ${err.message}` });
  }

  console.log(`[Workspace] session=${req.params.id} → ${absolutePath}`);
  return res.json({ ok: true, sessionId: req.params.id, projectPath: absolutePath });
});
