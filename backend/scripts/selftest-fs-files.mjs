import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { workspaceRouter } from '../src/routes/workspace.js';
import { defaultProjectRoot } from '../src/config/projectRoot.js';

// Isolated fixture workspace. Scanning a real parent folder (C:\Project) made
// these assertions depend on unrelated files: the scanner's MAX_MATCHES cap
// could be reached before it ever walked into the repo, so `q` found nothing.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-fs-files-'));
const root = fs.realpathSync(tmp);            // same canonical form the API returns
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));

const put = (rel, text = 'x') => {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
};
put('README.md', '# fixture\n');
put('frontend/src/components/Sidebar.jsx', 'export default () => null;\n');
put('frontend/src/components/RightFileSidebar.jsx', 'export default () => null;\n');
put('frontend/src/index.css', 'body { margin: 0 }\n');
put('backend/server.js', 'console.log(1);\n');
// Every default-ignored folder, at the root and nested inside a kept folder.
for (const ignored of ['node_modules', '.git', 'dist', 'build', '.next', 'uploads', '__pycache__', '.cache', 'coverage']) {
  put(`${ignored}/junk.txt`);
  put(`frontend/${ignored}/junk.txt`);
}

const app = express();
app.use('/api', workspaceRouter);
const server = app.listen(0);
const port = server.address().port;
const get = async (qs) => (await fetch(`http://127.0.0.1:${port}/api/fs/files?${qs}`)).json();
const enc = encodeURIComponent;

const fails = [];
const check = (label, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? ' :: ' + extra : ''}`);
  if (!ok) fails.push(label);
};

const all = await get(`projectPath=${enc(root)}`);
console.log('root:', all.root);
check('returns files', all.files.length > 0, `${all.files.length} files, truncated=${all.truncated}`);
check('ignores node_modules', !all.files.some((f) => f.includes('node_modules')));
check('ignores .git', !all.files.some((f) => f.split('/').includes('.git')));
check('ignores dist', !all.files.some((f) => f.split('/').includes('dist')));
check('ignores uploads', !all.files.some((f) => f.split('/').includes('uploads')));
check('forward slashes only', !all.files.some((f) => f.includes('\\')));
check('respects 250 cap', all.files.length <= 250, `len=${all.files.length}`);
check('sorted ascending', all.files.every((f, i) => i === 0 || all.files[i - 1].localeCompare(f, undefined, { sensitivity: 'base' }) <= 0));
console.log('sample:', all.files.slice(0, 5).join(' | '));

const q = await get(`projectPath=${enc(root)}&q=sidebar`);
check('q filter works', q.files.length > 0 && q.files.every((f) => f.toLowerCase().includes('sidebar')), q.files.join(' | '));

const upper = await get(`projectPath=${enc(root)}&q=SIDEBAR`);
check('q is case-insensitive', upper.files.length === q.files.length, `${upper.files.length} vs ${q.files.length}`);

const nomatch = await get(`projectPath=${enc(root)}&q=zzzznotathing`);
check('no-match returns empty', nomatch.files.length === 0);

const bad = await get(`projectPath=${enc('C:/definitely/not/here')}`);
check('invalid projectPath falls back to default root', typeof bad.root === 'string' && bad.root === defaultProjectRoot(), bad.root);

const long = await get(`projectPath=${enc(root)}&q=${'x'.repeat(200)}`);
check('over-long query rejected', long.error !== undefined, long.error || '');

// ── sessionId path: what the running app actually sends ─────────────────────
// A real session row whose project_path points at a real folder. This is the
// path ChatWindow uses whenever a persisted session is open.
const { createSession, updateSessionWorkspace, deleteSession } = await import('../src/db/queries.js');

let dbOk = true;
let sessionId = null;
try {
  const s = await createSession();
  sessionId = s.id;
  await updateSessionWorkspace(sessionId, root);
} catch (err) {
  dbOk = false;
  console.warn('  (skipping sessionId tests — DB unavailable:', err.message + ')');
}

if (dbOk) {
  const bySession = await get(`sessionId=${enc(sessionId)}`);
  check('sessionId resolves its own workspace', bySession.root === root, `root=${bySession.root}`);
  check('sessionId returns files', bySession.files.length > 0, `${bySession.files.length} files`);

  const bySessionQ = await get(`sessionId=${enc(sessionId)}&q=sidebar`);
  check('sessionId + q filters', bySessionQ.files.length > 0 && bySessionQ.files.every((f) => f.toLowerCase().includes('sidebar')), bySessionQ.files.join(' | '));

  // Explicit projectPath (draft mode) must win over the stored session folder.
  const draftRoot = path.join(root, 'frontend', 'src');   // existing dir ≠ session root
  const draft = await get(`sessionId=${enc(sessionId)}&projectPath=${enc(draftRoot)}`);
  check('projectPath overrides sessionId (draft mode)', draft.root === draftRoot, `root=${draft.root}`);

  const unknown = await get(`sessionId=${enc('00000000-0000-0000-0000-000000000000')}`);
  check('unknown sessionId falls back, does not error', unknown.files !== undefined, unknown.error || '');

  await deleteSession(sessionId);
}

server.close();
console.log(fails.length === 0 ? '\nALL PASS' : `\nFAILURES: ${fails.join(', ')}`);
process.exit(fails.length === 0 ? 0 : 1);
