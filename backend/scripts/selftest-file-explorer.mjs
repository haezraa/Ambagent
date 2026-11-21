/**
 * scripts/selftest-file-explorer.mjs
 * ----------------------------------
 * Backend half of the right-hand File Explorer / Code Viewer:
 *
 *   GET /api/fs/tree  — one folder level, folders first, heavy dirs skipped
 *   GET /api/fs/read  — text content, binary detection, 500 KB cap, 403 escape
 *
 * Runs against a throwaway fixture folder so the assertions are deterministic.
 *
 * Run: node scripts/selftest-file-explorer.mjs
 */

import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';

const { workspaceRouter } = await import('../src/routes/workspace.js');

// ── fixture ──────────────────────────────────────────────────────────────────

const OUTSIDE = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-fe-out-'));
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-fe-'));

fs.writeFileSync(path.join(OUTSIDE, 'secret.txt'), 'jangan dibaca\n');
fs.mkdirSync(path.join(ROOT, 'src'));
fs.mkdirSync(path.join(ROOT, 'src', 'nested'));
fs.writeFileSync(path.join(ROOT, 'src', 'app.js'), "console.log('hi');\n");
fs.writeFileSync(path.join(ROOT, 'src', 'nested', 'deep.txt'), 'dalam\n');
fs.writeFileSync(path.join(ROOT, 'README.md'), '# halo\n');
fs.writeFileSync(path.join(ROOT, 'empty.txt'), '');
fs.writeFileSync(path.join(ROOT, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]));
fs.writeFileSync(path.join(ROOT, 'blob.bin'), Buffer.from([0x41, 0x00, 0x42]));   // no telling extension
for (const heavy of ['node_modules/pkg', '.git', 'dist', 'build', '.next', '__pycache__', '.cache', 'coverage']) {
  fs.mkdirSync(path.join(ROOT, ...heavy.split('/')), { recursive: true });
  fs.writeFileSync(path.join(ROOT, ...heavy.split('/'), 'junk.js'), 'junk\n');
}
const BIG_LINES = 20000;
const bigBody = Array.from({ length: BIG_LINES }, (_, i) => `baris log ${i} — xxxxxxxxxxxxxxxxxxxxxxx`).join('\n') + '\n';
fs.writeFileSync(path.join(ROOT, 'big.log'), bigBody);

// ── harness ──────────────────────────────────────────────────────────────────

const app = express();
app.use('/api', workspaceRouter);
const server = app.listen(0);
const port = server.address().port;
const enc = encodeURIComponent;

const get = async (route) => {
  const res = await fetch(`http://127.0.0.1:${port}${route}`);
  return { status: res.status, body: await res.json() };
};
const tree = (params) => get(`/api/fs/tree?${params}`);
const read = (params) => get(`/api/fs/read?${params}`);
const at = (rel) => `projectPath=${enc(ROOT)}&path=${enc(rel)}`;

let failures = 0;
const check = (label, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
};

try {
  // ── /api/fs/tree ───────────────────────────────────────────────────────────

  const root = await tree(`projectPath=${enc(ROOT)}`);
  check('tree: 200 + entries', root.status === 200 && Array.isArray(root.body.entries), `status=${root.status}`);
  check('tree: root echoed', path.resolve(root.body.root) === path.resolve(ROOT), root.body.root);
  check('tree: dir asked for is relative', root.body.dir === '', `dir="${root.body.dir}"`);

  const names = root.body.entries.map((e) => e.name);
  check('tree: folders first, then files, both A–Z', names.join(',') === 'src,big.log,blob.bin,empty.txt,logo.png,README.md', names.join(','));
  check('tree: only folders before files', root.body.entries.findIndex((e) => e.type === 'file') === 1);

  for (const heavy of ['node_modules', '.git', 'dist', 'build', '.next', '__pycache__', '.cache', 'coverage']) {
    check(`tree: ${heavy} hidden`, !names.includes(heavy));
  }

  const fileItem = root.body.entries.find((e) => e.name === 'README.md');
  check('tree: file carries a size', fileItem.size === 7, `size=${fileItem.size}`);
  check('tree: file type + relative forward-slash path', fileItem.type === 'file' && fileItem.path === 'README.md', fileItem.path);
  const dirItem = root.body.entries.find((e) => e.name === 'src');
  check('tree: dir type, no size', dirItem.type === 'dir' && dirItem.size === null);

  const sub = await tree(`projectPath=${enc(ROOT)}&dir=src`);
  const subNames = sub.body.entries.map((e) => e.name);
  check('tree: lazy sub-folder listing', subNames.join(',') === 'nested,app.js', subNames.join(','));
  check('tree: sub-folder paths stay relative to the root', sub.body.entries[1].path === 'src/app.js', sub.body.entries[1].path);
  check('tree: sub-folder label reported', sub.body.dir === 'src', sub.body.dir);

  const alias = await tree(`workspacePath=${enc(ROOT)}`);
  check('tree: workspacePath is accepted too', alias.status === 200 && alias.body.entries.length === names.length);

  const escape = await tree(`projectPath=${enc(ROOT)}&dir=..`);
  check('tree: ../ is refused with 403', escape.status === 403, `status=${escape.status}`);
  const escapeDeep = await tree(`projectPath=${enc(ROOT)}&dir=src/../..`);
  check('tree: src/../.. is refused with 403', escapeDeep.status === 403, `status=${escapeDeep.status}`);

  const missing = await tree(`projectPath=${enc(ROOT)}&dir=src/nope`);
  check('tree: unknown folder is a 400', missing.status === 400, `status=${missing.status}`);

  // ── /api/fs/read ───────────────────────────────────────────────────────────

  const appJs = await read(at('src/app.js'));
  check('read: text file content', appJs.body.content === "console.log('hi');\n", JSON.stringify(appJs.body.content));
  check('read: flags + metadata', appJs.body.isBinary === false && appJs.body.truncated === false && appJs.body.size === 19, JSON.stringify({ ...appJs.body, content: undefined }));
  check('read: line count ignores the trailing newline', appJs.body.lineCount === 1, `lineCount=${appJs.body.lineCount}`);

  const empty = await read(at('empty.txt'));
  check('read: empty file', empty.body.content === '' && empty.body.lineCount === 0 && empty.body.isBinary === false);

  const png = await read(at('logo.png'));
  check('read: image detected by extension', png.body.isBinary === true && png.body.content === '' && png.body.size === 7);
  const bin = await read(at('blob.bin'));
  check('read: null byte detected without a telling extension', bin.body.isBinary === true, JSON.stringify(bin.body));

  const big = await read(at('big.log'));
  check('read: large file is truncated', big.body.truncated === true, `size=${big.body.size}`);
  check('read: large file reports its real size', big.body.size === Buffer.byteLength(bigBody));
  check('read: large file sends at most 500 KB', Buffer.byteLength(big.body.content) <= 500 * 1024, `${Buffer.byteLength(big.body.content)} bytes`);
  check('read: large file still counts lines', big.body.lineCount > 1000, `lineCount=${big.body.lineCount}`);

  const traversal = await read(`projectPath=${enc(ROOT)}&path=${enc('../secret.txt')}`);
  check('read: ../ is refused with 403', traversal.status === 403, `status=${traversal.status}`);
  const sibling = await read(`projectPath=${enc(OUTSIDE)}&path=${enc('../' + path.basename(ROOT) + '/README.md')}`);
  check('read: cannot reach a sibling folder', sibling.status === 403, `status=${sibling.status}`);
  const absolute = await read(`projectPath=${enc(ROOT)}&path=${enc(path.join(OUTSIDE, 'secret.txt'))}`);
  check('read: absolute outside path is refused with 403', absolute.status === 403, `status=${absolute.status}`);
  const dirRead = await read(at('src'));
  check('read: folder is a 400', dirRead.status === 400, `status=${dirRead.status}`);
  const gone = await read(at('src/nope.js'));
  check('read: missing file is a 404', gone.status === 404, `status=${gone.status}`);
  const noPath = await read(`projectPath=${enc(ROOT)}`);
  check('read: missing path is a 400', noPath.status === 400, `status=${noPath.status}`);
} catch (err) {
  check(`harness failed: ${err.message}`, false);
} finally {
  server.close();
  fs.rmSync(ROOT, { recursive: true, force: true });
  fs.rmSync(OUTSIDE, { recursive: true, force: true });
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
