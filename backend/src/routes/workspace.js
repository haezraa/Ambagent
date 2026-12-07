/**
 * src/routes/workspace.js
 * -----------------------
 * Per-session workspace management.
 *
 *   GET   /api/fs/browse?path=...      — folder browser for the UI
 *   POST  /api/workspace/pick-folder   — native folder dialog (Explorer)
 *   GET   /api/fs/files?...            — flat file list for the @ mention picker
 *   GET   /api/fs/tree?...&dir=...     — one folder level for the right sidebar
 *   GET   /api/fs/read?...&path=...    — file content for the code viewer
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
import { validatePath } from '../guardrails/enforcer.js';
import { restoreSnapshot } from '../utils/snapshots.js';
import { pickFolder } from '../utils/folderPicker.js';

export const workspaceRouter = express.Router();

// Folders that are never worth offering in an @ mention and are expensive to walk.
const IGNORED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', 'uploads', '__pycache__',
  '.cache', 'coverage',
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

// ── POST /api/workspace/pick-folder ───────────────────────────────────────────
//
// Opens the OS folder dialog (Explorer on Windows) and returns the chosen
// folder. Body: { initialPath? } — used as the dialog's starting location when
// it still exists. Cancelling is not an error: { canceled: true }.

workspaceRouter.post('/workspace/pick-folder', async (req, res) => {
  const rawInitial = typeof req.body?.initialPath === 'string' ? req.body.initialPath.trim() : '';

  let initialPath = '';
  if (rawInitial) {
    const check = resolveExistingDirectory(rawInitial);
    if (check.valid) initialPath = check.resolved;
  }

  try {
    const result = await pickFolder({ initialPath });
    if (result.canceled) return res.json({ canceled: true });
    if (result.error) return res.status(result.unsupported ? 501 : 500).json({ error: result.error });

    const check = resolveExistingDirectory(result.path);
    if (!check.valid) return res.status(400).json({ error: check.error });
    return res.json({ path: canonicalPath(check.resolved) });
  } catch (err) {
    console.error('[Workspace] Folder picker failed:', err);
    return res.status(500).json({ error: `Gagal membuka dialog folder: ${err.message}` });
  }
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

// ── GET /api/fs/tree — one folder level for the right-hand file explorer ──────
//
// `?sessionId=` or `?projectPath=` picks the root, `&dir=<rel>` the folder to
// list (empty = project root). Lazy on purpose: the sidebar asks for one level
// at a time and fetches a sub-folder only when it is expanded.

const relPath = (root, full) => path.relative(root, full).split(path.sep).join('/');
const queryStr = (value) => (typeof value === 'string' ? value.trim() : '');

// Folders A–Z first, then files A–Z.
function sortEntries(entries) {
  return entries.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

workspaceRouter.get('/fs/tree', async (req, res) => {
  const sessionId = queryStr(req.query.sessionId);
  const projectPath = queryStr(req.query.projectPath) || queryStr(req.query.workspacePath);
  const dir = queryStr(req.query.dir);

  let root;
  try {
    root = await resolveWorkspaceRoot({ sessionId, projectPath });
  } catch (err) {
    return res.status(500).json({ error: `Gagal membaca workspace: ${err.message}` });
  }

  // Same confinement the agent tools use: never leave the session's folder.
  const target = validatePath(dir || '.', root);
  if (!target.valid) return res.status(403).json({ error: target.error });

  let dirents;
  try {
    if (!fs.statSync(target.resolvedPath).isDirectory()) throw new Error('bukan folder');
    dirents = fs.readdirSync(target.resolvedPath, { withFileTypes: true });
  } catch (err) {
    return res.status(400).json({ error: `Tidak bisa membaca folder "${dir || '.'}": ${err.message}` });
  }

  const entries = [];
  for (const dirent of dirents) {
    const full = path.join(target.resolvedPath, dirent.name);
    let isDir = dirent.isDirectory();
    if (dirent.isSymbolicLink()) {
      try { isDir = fs.statSync(full).isDirectory(); } catch { continue; }   // dangling link
    }
    if (isDir ? IGNORED_DIRS.has(dirent.name) : !dirent.isFile()) continue;

    let size = null;
    if (!isDir) {
      try { size = fs.statSync(full).size; } catch { size = null; }
    }
    entries.push({ name: dirent.name, path: relPath(root, full), type: isDir ? 'dir' : 'file', size });
  }

  const rel = relPath(root, target.resolvedPath);
  return res.json({
    root,
    dir: rel.startsWith('..') ? '' : rel,
    entries: sortEntries(entries),
  });
});

// ── GET /api/fs/read — file content for the code viewer ──────────────────────

const MAX_READ_BYTES = 500 * 1024;

// Extensions that are never text (the null-byte probe below catches the rest).
const BINARY_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.avif', '.pdf',
  '.zip', '.gz', '.tgz', '.tar', '.7z', '.rar', '.exe', '.dll', '.so', '.dylib',
  '.woff', '.woff2', '.ttf', '.otf', '.eot', '.mp3', '.mp4', '.mov', '.avi',
  '.webm', '.wav', '.ogg', '.o', '.a', '.class', '.jar', '.wasm', '.bin', '.db',
  '.sqlite', '.node',
]);

async function readHead(file, bytes) {
  const fh = await fs.promises.open(file, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const { bytesRead } = await fh.read(buf, 0, bytes, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

workspaceRouter.get('/fs/read', async (req, res) => {
  const sessionId = queryStr(req.query.sessionId);
  const projectPath = queryStr(req.query.projectPath) || queryStr(req.query.workspacePath);
  const requested = queryStr(req.query.path);
  if (!requested) return res.status(400).json({ error: 'path wajib diisi.' });

  let root;
  try {
    root = await resolveWorkspaceRoot({ sessionId, projectPath });
  } catch (err) {
    return res.status(500).json({ error: `Gagal membaca workspace: ${err.message}` });
  }

  const check = validatePath(requested, root);
  if (!check.valid) return res.status(403).json({ error: check.error });

  let stat;
  try {
    stat = fs.statSync(check.resolvedPath);
  } catch {
    return res.status(404).json({ error: `File tidak ditemukan: "${requested}".` });
  }
  if (!stat.isFile()) return res.status(400).json({ error: `"${requested}" bukan file.` });

  const filePath = relPath(root, check.resolvedPath);
  const size = stat.size;
  const binary = { path: filePath, isBinary: true, size, content: '', lineCount: 0, truncated: false };

  if (BINARY_EXT.has(path.extname(filePath).toLowerCase())) return res.json(binary);

  // Probe the head for a null byte — the classic "this is not text" tell.
  const head = await readHead(check.resolvedPath, Math.min(8192, size));
  if (head.includes(0)) return res.json(binary);

  const truncated = size > MAX_READ_BYTES;
  const buf = truncated || size > head.length ? await readHead(check.resolvedPath, truncated ? MAX_READ_BYTES : size) : head;
  // A hard cut can split a multi-byte character: drop the leftover replacement char.
  const content = truncated ? buf.toString('utf8').replace(/\uFFFD+$/, '') : buf.toString('utf8');

  return res.json({
    path: filePath,
    isBinary: false,
    size,
    truncated,
    content,
    lineCount: content === '' ? 0 : content.split('\n').length - (content.endsWith('\n') ? 1 : 0),
  });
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
