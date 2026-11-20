/**
 * Self-test for per-project rules (backend/src/utils/projectRules.js) and the
 * snapshot auto-cleanup (backend/src/utils/snapshots.js).
 *
 * Covers: AMBAGENT.md / AGENTS.md discovery at the workspace root, the 8 000
 * char cap, non-root and non-file names being ignored, the system-prompt
 * injection, TTL-based deletion (env override included), the maxSnapshots cap,
 * the throttle on createSnapshot, and that non-snapshot files in the snapshot
 * directory are never touched.
 */
import crypto from 'node:crypto';
import fs     from 'node:fs';
import os     from 'node:os';
import path   from 'node:path';
import {
  loadProjectRules, buildProjectRulesSection, MAX_RULES_CHARS,
} from '../src/utils/projectRules.js';
import { buildSystemPrompt } from '../src/agent/systemPrompt.js';
import {
  cleanupOldSnapshots, createSnapshot, resetCleanupThrottle, cleanupThrottleAt,
  SNAPSHOTS_DIR, ensureSnapshotsDir,
} from '../src/utils/snapshots.js';

const fails = [];
const check = (label, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? ' :: ' + extra : ''}`);
  if (!ok) fails.push(label);
};

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-rules-'));
const write = (rel, content) => {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
};
const rmdir = (dir) => fs.rmSync(dir, { recursive: true, force: true });

// ── 1. No rule files ────────────────────────────────────────────────────────
const none = loadProjectRules(root);
check('empty workspace: ambagentMd null', none.ambagentMd === null);
check('empty workspace: agentsMd null', none.agentsMd === null);
check('empty workspace: combinedText empty', none.combinedText === '', JSON.stringify(none.combinedText));
check('empty workspace: no rules section', buildProjectRulesSection(root) === '');
check('empty workspace: prompt unchanged',
  !buildSystemPrompt(root).includes('PROJECT-SPECIFIC INSTRUCTIONS'));

// ── 2. Both files at the root ───────────────────────────────────────────────
write('AMBAGENT.md', '# Aturan\nGunakan 2 spasi indentasi.\n');
write('AGENTS.md', '# Agents\nSelalu jalankan node --check.\n');

const both = loadProjectRules(root);
check('root: AMBAGENT.md read', both.ambagentMd.includes('2 spasi indentasi'), String(both.ambagentMd).slice(0, 40));
check('root: AGENTS.md read', both.agentsMd.includes('node --check'));
check('root: combinedText has both headers',
  both.combinedText.includes('### AMBAGENT.md') && both.combinedText.includes('### AGENTS.md'));

const section = buildProjectRulesSection(root);
check('section: has PROJECT-SPECIFIC INSTRUCTIONS header', section.startsWith('## PROJECT-SPECIFIC INSTRUCTIONS'));
check('section: restates both file names',
  /AMBAGENT\.md: yes/.test(section) && /AGENTS\.md: yes/.test(section));

const prompt = buildSystemPrompt(root);
check('prompt: rules appended under header', prompt.includes('## PROJECT-SPECIFIC INSTRUCTIONS'));
check('prompt: AMBAGENT.md body present', prompt.includes('2 spasi indentasi'));
check('prompt: AGENTS.md body present', prompt.includes('node --check'));
check('prompt: header comes after the default prompt',
  prompt.indexOf('## PROJECT-SPECIFIC INSTRUCTIONS') > prompt.indexOf('## OUTPUT FORMAT'));

// ── 3. Only AGENTS.md ───────────────────────────────────────────────────────
fs.rmSync(path.join(root, 'AMBAGENT.md'));
const agentsOnly = loadProjectRules(root);
check('agents-only: ambagentMd null', agentsOnly.ambagentMd === null);
check('agents-only: agentsMd read', agentsOnly.agentsMd.includes('node --check'));
check('agents-only: combinedText single section',
  agentsOnly.combinedText.startsWith('### AGENTS.md'));
fs.rmSync(path.join(root, 'AGENTS.md'));

// ── 4. Character cap ────────────────────────────────────────────────────────
const long = 'A'.repeat(MAX_RULES_CHARS + 1500);
write('AMBAGENT.md', long);
const capped = loadProjectRules(root);
check('cap: body truncated to MAX + marker',
  capped.ambagentMd.length > MAX_RULES_CHARS && capped.ambagentMd.length < MAX_RULES_CHARS + 200,
  `len=${capped.ambagentMd.length}`);
check('cap: truncation marker present', capped.ambagentMd.includes('[AMBAGENT.md dipotong pada 8000 karakter]'));
check('cap: keeps the head', capped.ambagentMd.startsWith('A'.repeat(100)));
fs.rmSync(path.join(root, 'AMBAGENT.md'));

// ── 5. Outside the root / not a regular file ────────────────────────────────
write('nested/AMBAGENT.md', 'nested rules must be ignored\n');
check('nested AMBAGENT.md ignored', loadProjectRules(root).ambagentMd === null);
fs.mkdirSync(path.join(root, 'AGENTS.md'), { recursive: true });
check('directory named AGENTS.md ignored', loadProjectRules(root).agentsMd === null);
fs.rmSync(path.join(root, 'AGENTS.md'), { recursive: true, force: true });

const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-rules-outside-'));
fs.writeFileSync(path.join(outside, 'AMBAGENT.md'), 'outside rules must not be read\n', 'utf8');
try {
  fs.symlinkSync(path.join(outside, 'AMBAGENT.md'), path.join(root, 'AMBAGENT.md'));
  check('symlink escaping the root ignored', loadProjectRules(root).ambagentMd === null);
} catch (err) {
  console.log(`SKIP  symlink case :: ${err.code || err.message}`);
}
fs.rmSync(path.join(root, 'AMBAGENT.md'), { force: true });
rmdir(outside);

// ── 6. Bad input is safe ────────────────────────────────────────────────────
const bad = loadProjectRules(undefined);
check('undefined projectRoot: empty result', bad.ambagentMd === null && bad.combinedText === '');
check('missing projectRoot dir: empty result', loadProjectRules(path.join(root, 'nope')).combinedText === '');

// ── 7. Cleanup: TTL ─────────────────────────────────────────────────────────
const snapDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-clean-'));
const DAY = 24 * 60 * 60 * 1000;
const mkSnap = ({ ageDays = 0, withBak = true, createdAt } = {}) => {
  const id = crypto.randomUUID();
  const when = createdAt ?? new Date(Date.now() - ageDays * DAY).toISOString();
  fs.writeFileSync(path.join(snapDir, `${id}.json`),
    JSON.stringify({ snapshotId: id, relativePath: 'a.js', projectRoot: root, existedBefore: withBak, createdAt: when }), 'utf8');
  if (withBak) fs.writeFileSync(path.join(snapDir, `${id}.bak`), 'old content\n', 'utf8');
  return id;
};
const present = (id, ext) => fs.existsSync(path.join(snapDir, `${id}.${ext}`));

const oldId    = mkSnap({ ageDays: 30 });
const freshId  = mkSnap({ ageDays: 1 });
const noBakId  = mkSnap({ ageDays: 30, withBak: false });
// Decoys that must survive every sweep.
fs.writeFileSync(path.join(snapDir, 'notes.txt'), 'keep me', 'utf8');
fs.writeFileSync(path.join(snapDir, 'notauuid.json'), '{"keep":true}', 'utf8');
fs.writeFileSync(path.join(snapDir, 'orphan.bak'), 'keep me too', 'utf8');

const swept = cleanupOldSnapshots({ dir: snapDir });
check('ttl: expired .json removed', !present(oldId, 'json'));
check('ttl: expired .bak removed', !present(oldId, 'bak'));
check('ttl: fresh snapshot kept', present(freshId, 'json') && present(freshId, 'bak'));
check('ttl: created-file snapshot (no .bak) expired', !present(noBakId, 'json'));
check('ttl: counts reported',
  swept.scanned === 3 && swept.deletedOld === 2 && swept.deletedOverflow === 0 && swept.remaining === 1,
  JSON.stringify(swept));
check('ttl: non-snapshot files untouched',
  fs.existsSync(path.join(snapDir, 'notes.txt')) &&
  fs.existsSync(path.join(snapDir, 'notauuid.json')) &&
  fs.existsSync(path.join(snapDir, 'orphan.bak')));

// ── 8. Cleanup: maxAgeDays override + env ───────────────────────────────────
const threeDays = mkSnap({ ageDays: 3 });
cleanupOldSnapshots({ dir: snapDir, maxAgeDays: 1 });
check('maxAgeDays option honoured', !present(threeDays, 'json'));

const envId = mkSnap({ ageDays: 3 });
process.env.SNAPSHOT_TTL_DAYS = '2';
cleanupOldSnapshots({ dir: snapDir });
delete process.env.SNAPSHOT_TTL_DAYS;
check('SNAPSHOT_TTL_DAYS env honoured', !present(envId, 'json'));

// ── 9. Cleanup: maxSnapshots cap ────────────────────────────────────────────
for (const id of [freshId]) fs.rmSync(path.join(snapDir, `${id}.json`), { force: true });
const older = mkSnap({ ageDays: 5 });
const newer = mkSnap({ ageDays: 4 });
const newest = mkSnap({ ageDays: 3 });
const capped2 = cleanupOldSnapshots({ dir: snapDir, maxSnapshots: 2 });
check('cap: oldest removed first', !present(older, 'json') && !present(older, 'bak'));
check('cap: newest kept', present(newer, 'json') && present(newest, 'json'));
check('cap: counts reported',
  capped2.deletedOverflow === 1 && capped2.remaining === 2, JSON.stringify(capped2));

// ── 10. Cleanup: mtime fallback + missing directory ─────────────────────────
const legacyId = crypto.randomUUID();
fs.writeFileSync(path.join(snapDir, `${legacyId}.json`), '{ "legacy": true }', 'utf8');
const longAgo = new Date(Date.now() - 30 * DAY);
fs.utimesSync(path.join(snapDir, `${legacyId}.json`), longAgo, longAgo);
cleanupOldSnapshots({ dir: snapDir, maxSnapshots: 999 });
check('mtime fallback used for legacy metadata', !present(legacyId, 'json'));

const missing = cleanupOldSnapshots({ dir: path.join(snapDir, 'does-not-exist') });
check('missing directory is a no-op',
  missing.scanned === 0 && missing.deletedOld === 0 && missing.remaining === 0, JSON.stringify(missing));

check('decoys still untouched after every sweep',
  fs.existsSync(path.join(snapDir, 'notes.txt')) &&
  fs.existsSync(path.join(snapDir, 'notauuid.json')) &&
  fs.existsSync(path.join(snapDir, 'orphan.bak')));
rmdir(snapDir);

// ── 11. Throttle on createSnapshot (real snapshot dir) ──────────────────────
ensureSnapshotsDir();
const created = [];
resetCleanupThrottle();
check('throttle: reset clears timestamp', cleanupThrottleAt() === 0);

const first = await createSnapshot({
  projectRoot: root, relativePath: 'src/x.js', existedBefore: true, previousContent: 'old\n',
});
created.push(first.snapshotId);
const stampAfterFirst = cleanupThrottleAt();
check('throttle: first snapshot sweeps', stampAfterFirst > 0, String(stampAfterFirst));

const second = await createSnapshot({
  projectRoot: root, relativePath: 'src/x.js', existedBefore: true, previousContent: 'old\n',
});
created.push(second.snapshotId);
check('throttle: second snapshot within 6 h does not re-sweep', cleanupThrottleAt() === stampAfterFirst);
check('throttle: new snapshots survive their own sweep',
  fs.existsSync(path.join(SNAPSHOTS_DIR, `${first.snapshotId}.json`)) &&
  fs.existsSync(path.join(SNAPSHOTS_DIR, `${second.snapshotId}.json`)));

// ── 12. Default sweep on the real snapshot dir is well-formed ───────────────
const real = cleanupOldSnapshots();
check('real dir sweep returns a summary',
  Number.isInteger(real.scanned) && Number.isInteger(real.remaining) && real.remaining <= real.scanned,
  JSON.stringify(real));

// ── teardown ────────────────────────────────────────────────────────────────
for (const id of created) {
  fs.rmSync(path.join(SNAPSHOTS_DIR, `${id}.json`), { force: true });
  fs.rmSync(path.join(SNAPSHOTS_DIR, `${id}.bak`), { force: true });
}
rmdir(root);

console.log(fails.length === 0 ? '\nALL PASS' : `\nFAILURES: ${fails.join(', ')}`);
process.exit(fails.length === 0 ? 0 : 1);
