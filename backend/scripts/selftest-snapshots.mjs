/**
 * Self-test for 1-click restore snapshots (backend/src/utils/snapshots.js).
 *
 * Covers: snapshot of an edited file, snapshot of a brand-new file, restoring
 * old content, deleting a file the agent created, and refusal of bogus /
 * traversal snapshot ids or metadata.
 */
import fs   from 'node:fs';
import os   from 'node:os';
import path from 'node:path';
import { validatePath } from '../src/guardrails/enforcer.js';
import {
  createSnapshot, readSnapshotMeta, restoreSnapshot, SNAPSHOTS_DIR,
} from '../src/utils/snapshots.js';

const fails = [];
const check = (label, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? ' :: ' + extra : ''}`);
  if (!ok) fails.push(label);
};

const cleanup = [];
const track = (id) => cleanup.push(id);

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-snap-'));
const abs  = (rel) => path.join(root, rel);
const write = (rel, content) => {
  fs.mkdirSync(path.dirname(abs(rel)), { recursive: true });
  fs.writeFileSync(abs(rel), content, 'utf8');
};

// ── 1. Snapshot of a file that existed (edit_file case) ─────────────────────
write('src/app.js', 'const OLD = 1;\n');
const edited = await createSnapshot({
  projectRoot: root,
  relativePath: 'src/app.js',
  existedBefore: true,
  previousContent: 'const OLD = 1;\n',
});
track(edited.snapshotId);

check('edit: uuid snapshotId', /^[0-9a-f-]{36}$/i.test(edited.snapshotId), edited.snapshotId);
check('edit: meta existedBefore true', edited.existedBefore === true);
check('edit: .bak written', fs.existsSync(path.join(SNAPSHOTS_DIR, `${edited.snapshotId}.bak`)));
check('edit: .json written', fs.existsSync(path.join(SNAPSHOTS_DIR, `${edited.snapshotId}.json`)));
check('edit: meta has createdAt', typeof edited.createdAt === 'string' && !Number.isNaN(Date.parse(edited.createdAt)));

// Agent overwrites the file, then the user clicks "Pulihkan".
fs.writeFileSync(abs('src/app.js'), 'const NEW = 2;\n', 'utf8');
const restored = await restoreSnapshot(edited.snapshotId);
check('edit: restore ok', restored.ok === true && restored.action === 'restored', JSON.stringify(restored));
check('edit: old content back', fs.readFileSync(abs('src/app.js'), 'utf8') === 'const OLD = 1;\n');
check('edit: restoredPath relative', restored.restoredPath === 'src/app.js');

// ── 2. Restore recreates a deleted file (delete_file case) ──────────────────
write('src/gone.js', 'module.exports = 42;\n');
const deleted = await createSnapshot({
  projectRoot: root,
  relativePath: 'src/gone.js',
  existedBefore: true,
  previousContent: 'module.exports = 42;\n',
});
track(deleted.snapshotId);
fs.rmSync(abs('src/gone.js'));
fs.rmSync(abs('src'), { recursive: true, force: true });   // parent dir gone too

const recreated = await restoreSnapshot(deleted.snapshotId);
check('delete: restore ok', recreated.ok === true && recreated.action === 'restored', JSON.stringify(recreated));
check('delete: file recreated with parent dir', fs.readFileSync(abs('src/gone.js'), 'utf8') === 'module.exports = 42;\n');

// ── 3. Snapshot of a brand-new file (write_file case) ───────────────────────
const created = await createSnapshot({
  projectRoot: root,
  relativePath: 'src/new-file.js',
  existedBefore: false,
});
track(created.snapshotId);

check('new: meta existedBefore false', created.existedBefore === false);
check('new: no .bak file', !fs.existsSync(path.join(SNAPSHOTS_DIR, `${created.snapshotId}.bak`)));

fs.mkdirSync(abs('src'), { recursive: true });
write('src/new-file.js', 'brand new\n');
const undone = await restoreSnapshot(created.snapshotId);
check('new: restore ok', undone.ok === true && undone.action === 'deleted', JSON.stringify(undone));
check('new: file removed from workspace', !fs.existsSync(abs('src/new-file.js')));

// ── 4. Invalid snapshot ids ─────────────────────────────────────────────────
for (const bad of ['', 'not-a-uuid', '../../etc/passwd', `${'a'.repeat(36)}`, null, 42, undefined]) {
  const out = await restoreSnapshot(bad);
  check(`reject bad id: ${String(bad).slice(0, 24)}`, Boolean(out.error), out.error);
}

const missing = await restoreSnapshot('11111111-2222-3333-4444-555555555555');
check('unknown but well-formed uuid → not found', Boolean(missing.error));

// ── 5. Traversal in metadata is refused on restore ─────────────────────────
const evilId = '99999999-8888-7777-6666-555555555555';
fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
fs.writeFileSync(path.join(SNAPSHOTS_DIR, `${evilId}.bak`), 'pwned\n', 'utf8');
fs.writeFileSync(path.join(SNAPSHOTS_DIR, `${evilId}.json`), JSON.stringify({
  snapshotId: evilId,
  relativePath: '../outside.txt',
  projectRoot : root,
  existedBefore: true,
  createdAt   : new Date().toISOString(),
}), 'utf8');

const evil = await restoreSnapshot(evilId);
check('traversal metadata refused', Boolean(evil.error) && /ditolak/i.test(evil.error), evil.error);
check('traversal wrote nothing outside root',
  !fs.existsSync(path.join(path.dirname(root), 'outside.txt')));
fs.rmSync(path.join(SNAPSHOTS_DIR, `${evilId}.json`), { force: true });
fs.rmSync(path.join(SNAPSHOTS_DIR, `${evilId}.bak`), { force: true });

// ── 6. Guard still holds for absolute-outside paths ────────────────────────
check('validatePath blocks absolute escape', validatePath('/etc/passwd', root).valid === false);

// ── 7. Double restore is harmless ──────────────────────────────────────────
const again = await restoreSnapshot(edited.snapshotId);
check('second restore still succeeds', again.ok === true && again.action === 'restored');

// ── teardown ───────────────────────────────────────────────────────────────
for (const id of cleanup) {
  fs.rmSync(path.join(SNAPSHOTS_DIR, `${id}.json`), { force: true });
  fs.rmSync(path.join(SNAPSHOTS_DIR, `${id}.bak`), { force: true });
}
fs.rmSync(root, { recursive: true, force: true });

console.log(fails.length === 0 ? '\nALL PASS' : `\nFAILURES: ${fails.join(', ')}`);
process.exit(fails.length === 0 ? 0 : 1);