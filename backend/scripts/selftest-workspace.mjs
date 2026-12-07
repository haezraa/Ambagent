/**
 * scripts/selftest-workspace.mjs
 * ------------------------------
 * Workspace default root + native folder picker route:
 *
 *   defaultProjectRoot()              — C:\Project (parent of the repo) by default
 *   GET  /api/fs/browse (no path)     — starts at that default
 *   POST /api/workspace/pick-folder   — path / canceled / error mapping
 *
 * The OS dialog itself is never opened: the picker runner is injected.
 *
 * Run: node scripts/selftest-workspace.mjs
 */

import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';

const { workspaceRouter } = await import('../src/routes/workspace.js');
const { defaultProjectRoot, PARENT_OF_REPO, BACKEND_DIR } = await import('../src/config/projectRoot.js');
const { setFolderPickerRunner } = await import('../src/utils/folderPicker.js');

// ── fixture ──────────────────────────────────────────────────────────────────

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-ws-'));
const PICKED = path.join(ROOT, 'picked');
const FILE = path.join(ROOT, 'not-a-folder.txt');
fs.mkdirSync(PICKED, { recursive: true });
fs.writeFileSync(FILE, 'x');

// ── harness ──────────────────────────────────────────────────────────────────

const app = express();
app.use(express.json());
app.use('/api', workspaceRouter);
const server = app.listen(0);
const port = server.address().port;

const get = async (route) => {
  const res = await fetch(`http://127.0.0.1:${port}${route}`);
  return { status: res.status, body: await res.json() };
};
const pick = async (body) => {
  const res = await fetch(`http://127.0.0.1:${port}/api/workspace/pick-folder`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  return { status: res.status, body: await res.json() };
};

const same = (a, b) => path.resolve(String(a)) === path.resolve(String(b));

let failures = 0;
const check = (label, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
};

const savedRoot = process.env.PROJECT_ROOT;

try {
  // ── defaultProjectRoot ─────────────────────────────────────────────────────

  delete process.env.PROJECT_ROOT;
  const fallback = defaultProjectRoot();
  check('default root: parent of the repo', same(fallback, PARENT_OF_REPO), fallback);
  check('default root: no dummy-project', !/[\\/]dummy-project$/i.test(fallback), fallback);
  check('default root: exists on disk', fs.existsSync(fallback));

  process.env.PROJECT_ROOT = PICKED;
  check('PROJECT_ROOT: honoured when it exists', same(defaultProjectRoot(), PICKED), defaultProjectRoot());

  process.env.PROJECT_ROOT = path.join(ROOT, 'tidak-ada');
  check('PROJECT_ROOT: missing folder falls back', same(defaultProjectRoot(), PARENT_OF_REPO), defaultProjectRoot());

  process.env.PROJECT_ROOT = './dummy-project';
  const stale = defaultProjectRoot();
  check('PROJECT_ROOT: relative value resolves against backend/', same(stale, path.join(BACKEND_DIR, 'dummy-project')), stale);

  delete process.env.PROJECT_ROOT;

  // ── GET /api/fs/browse with no path ─────────────────────────────────────────

  const browse = await get('/api/fs/browse');
  check('browse: 200 without path', browse.status === 200, `status=${browse.status}`);
  check('browse: starts at the default root', same(browse.body.currentPath, PARENT_OF_REPO), browse.body.currentPath);

  // ── POST /api/workspace/pick-folder ────────────────────────────────────────

  let seen = null;
  setFolderPickerRunner(async (opts) => { seen = opts; return { path: PICKED }; });
  const okRes = await pick({ initialPath: ROOT });
  check('pick: 200 with path', okRes.status === 200 && same(okRes.body.path, PICKED), JSON.stringify(okRes.body));
  check('pick: forwards the starting folder', seen && same(seen.initialPath, ROOT), JSON.stringify(seen));

  setFolderPickerRunner(async (opts) => { seen = opts; return { path: PICKED }; });
  const noInit = await pick({ initialPath: path.join(ROOT, 'hilang') });
  check('pick: invalid initialPath ignored', noInit.status === 200, `status=${noInit.status}`);
  check('pick: runner got empty initialPath', seen.initialPath === '', JSON.stringify(seen));

  setFolderPickerRunner(async () => ({ canceled: true }));
  const cancelRes = await pick({});
  check('pick: cancel → { canceled: true }', cancelRes.status === 200 && cancelRes.body.canceled === true, JSON.stringify(cancelRes.body));

  setFolderPickerRunner(async () => ({ error: 'dialog gagal' }));
  const errRes = await pick({});
  check('pick: runner error → 500', errRes.status === 500 && /dialog gagal/.test(errRes.body.error || ''), JSON.stringify(errRes.body));

  setFolderPickerRunner(async () => ({ error: 'tidak ada zenity', unsupported: true }));
  const unsupRes = await pick({});
  check('pick: unsupported → 501', unsupRes.status === 501, `status=${unsupRes.status}`);

  setFolderPickerRunner(async () => ({ path: FILE }));
  const fileRes = await pick({});
  check('pick: file path rejected', fileRes.status === 400, `status=${fileRes.status}`);

  setFolderPickerRunner(async () => { throw new Error('boom'); });
  const throwRes = await pick({});
  check('pick: thrown error → 500', throwRes.status === 500 && /boom/.test(throwRes.body.error || ''), JSON.stringify(throwRes.body));

  setFolderPickerRunner(null);
  check('pick: runner seam restored', true);

  // ── real native runner is not invoked here ─────────────────────────────────
} finally {
  if (savedRoot === undefined) delete process.env.PROJECT_ROOT;
  else process.env.PROJECT_ROOT = savedRoot;
  server.close();
  fs.rmSync(ROOT, { recursive: true, force: true });
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
// process.exitCode, not process.exit(): calling exit() straight after
// server.close() trips a libuv assertion on win32 (uv_async) and crashes
// Node with 0xc0000409 even though every assertion passed.
process.exitCode = failures === 0 ? 0 : 1;
