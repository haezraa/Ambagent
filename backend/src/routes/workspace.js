/**
 * src/routes/workspace.js
 * -----------------------
 * Per-session workspace management.
 *
 *   GET   /api/fs/browse?path=...      — folder browser for the UI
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

export const workspaceRouter = express.Router();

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
