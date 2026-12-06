/**
 * scripts/selftest-app-settings.mjs
 * ---------------------------------
 * Settings feature checks (no dev server, no destructive writes to real data):
 *
 *   1. appSettings.js   — defaults, patch validation, persistence (isolated file)
 *   2. systemPrompt.js  — global prompt section merged with project rules
 *   3. projectRules.js  — AMBAGENT.md editor read/write + size/symlink guards
 *   4. snapshots.js     — stats + expired/all cleanup on an isolated fixture dir
 *   5. routes           — /settings/app, /settings/project-rules,
 *                         /settings/snapshots (+cleanup validation),
 *                         DELETE /sessions confirm gate (400 path only)
 *   6. opencodeBridge   — maxToolSteps stops the turn cleanly; global prompt
 *                         forwarded on the first turn (stub OpenCode server)
 *
 * Run: node scripts/selftest-app-settings.mjs
 */

import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

let failures = 0;
function check(label, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-appset-'));
process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} });

// Isolate the settings file BEFORE the config module loads.
process.env.APP_SETTINGS_FILE = path.join(tmp, 'app-settings.json');
// Same for the LLM settings so POST /settings/llm never touches real keys.
process.env.LLM_SETTINGS_FILE = path.join(tmp, 'llm-settings.json');

const {
  getAppSettings, saveAppSettings, resetAppSettingsCache, DEFAULT_APP_SETTINGS,
} = await import('../src/config/appSettings.js');
const { buildSystemPrompt } = await import('../src/agent/systemPrompt.js');
const { readProjectRulesFile, writeProjectRulesFile, MAX_RULES_CHARS } = await import('../src/utils/projectRules.js');
const { getSnapshotStats, cleanupSnapshots } = await import('../src/utils/snapshots.js');

// ── 1. appSettings defaults & validation ─────────────────────────────────────

{
  const d = getAppSettings();
  check('defaults: engineMode auto', d.engineMode === 'auto');
  check('defaults: approval smart', d.defaultApprovalMode === 'smart');
  check('defaults: maxToolSteps 25', d.maxToolSteps === 25);
  check('defaults: maxTokens 4096', d.maxTokens === 4096);
  check('defaults: retention 7', d.snapshotRetentionDays === 7);
  check('defaults: uiPrefs', d.uiPrefs.autoExpandThought === false && d.uiPrefs.autoExpandBash === true && d.uiPrefs.codeFontSize === 'normal');
  check('defaults: autoExpandDiff off', d.uiPrefs.autoExpandDiff === false);

  const saved = saveAppSettings({ maxToolSteps: 40, maxTokens: 1024, uiPrefs: { codeFontSize: 'large' } });
  check('patch: partial merge keeps other fields', saved.maxToolSteps === 40 && saved.maxTokens === 1024 && saved.engineMode === 'auto' && saved.uiPrefs.autoExpandBash === true && saved.uiPrefs.codeFontSize === 'large');

  const diffOn = saveAppSettings({ uiPrefs: { autoExpandDiff: true } });
  check('patch: uiPrefs.autoExpandDiff accepted', diffOn.uiPrefs.autoExpandDiff === true && diffOn.uiPrefs.autoExpandBash === true);
  const diffOff = saveAppSettings({ uiPrefs: { autoExpandDiff: false } });
  check('patch: uiPrefs.autoExpandDiff back to false', diffOff.uiPrefs.autoExpandDiff === false);

  // Two-way sync: pill mengirim POST {defaultApprovalMode} saja.
  saveAppSettings({
    engineMode: 'opencode', maxToolSteps: 30, maxTokens: 2048, globalSystemPrompt: 'jangan dihapus',
    snapshotRetentionDays: 3, uiPrefs: { autoExpandDiff: true, codeFontSize: 'large' },
  });
  const fromPill = saveAppSettings({ defaultApprovalMode: 'off' });
  check('pill→settings: partial patch keeps every other field',
    fromPill.defaultApprovalMode === 'off' && fromPill.engineMode === 'opencode' && fromPill.maxToolSteps === 30
    && fromPill.maxTokens === 2048 && fromPill.globalSystemPrompt === 'jangan dihapus'
    && fromPill.snapshotRetentionDays === 3 && fromPill.uiPrefs.autoExpandDiff === true
    && fromPill.uiPrefs.codeFontSize === 'large');

  // Kembalikan state yang diasumsikan oleh cek persistence di bawah.
  saveAppSettings({
    engineMode: 'auto', maxToolSteps: 40, maxTokens: 1024, globalSystemPrompt: '',
    snapshotRetentionDays: 7, uiPrefs: { autoExpandDiff: false },
  });

  resetAppSettingsCache();
  const reloaded = getAppSettings();
  check('persistence: survives cache reset (disk round-trip)', reloaded.maxToolSteps === 40 && reloaded.maxTokens === 1024 && reloaded.uiPrefs.codeFontSize === 'large');

  // Nilai yang dibaca UI untuk pill approval berasal dari endpoint yang sama.
  saveAppSettings({ defaultApprovalMode: 'manual' });
  resetAppSettingsCache();
  check('sync: defaultApprovalMode persisted for the pill', getAppSettings().defaultApprovalMode === 'manual');
  saveAppSettings({ defaultApprovalMode: 'smart' });

  const bad = [
    [{ engineMode: 'turbo' }, 'engineMode'],
    [{ defaultApprovalMode: 'yolo' }, 'approvalMode'],
    [{ uiPrefs: { autoExpandDiff: 'yes' } }, 'autoExpandDiff'],
    [{ maxToolSteps: 4 }, 'steps low'],
    [{ maxToolSteps: 101 }, 'steps high'],
    [{ maxToolSteps: 12.5 }, 'steps float'],
    [{ maxTokens: 255 }, 'tokens low'],
    [{ maxTokens: 32769 }, 'tokens high'],
    [{ maxTokens: 800.5 }, 'tokens float'],
    [{ snapshotRetentionDays: 10 }, 'retention'],
    [{ globalSystemPrompt: 'x'.repeat(4001) }, 'prompt too long'],
    [{ uiPrefs: { codeFontSize: 'huge' } }, 'font size'],
    [{ uiPrefs: { autoExpandBash: 'yes' } }, 'bool'],
  ];
  for (const [patch, label] of bad) {
    let threw = false;
    try { saveAppSettings(patch); } catch { threw = true; }
    check(`validation rejects ${label}`, threw);
  }
  check('validation: corrupt file falls back to defaults', (() => {
    fs.writeFileSync(process.env.APP_SETTINGS_FILE, '{not json');
    resetAppSettingsCache();
    const s = getAppSettings();
    return s.maxToolSteps === DEFAULT_APP_SETTINGS.maxToolSteps && s.engineMode === 'auto';
  })());
  saveAppSettings({ maxToolSteps: 25, snapshotRetentionDays: 7 });
}

// ── 2. system prompt: global section ─────────────────────────────────────────

{
  const ws = path.join(tmp, 'ws-prompt');
  fs.mkdirSync(ws, { recursive: true });
  fs.writeFileSync(path.join(ws, 'AMBAGENT.md'), 'ATURAN-PROJECT-XYZ');
  const withGlobal = buildSystemPrompt(ws, 'INSTRUKSI-GLOBAL-ABC');
  check('prompt: global section present', withGlobal.includes('GLOBAL USER INSTRUCTIONS') && withGlobal.includes('INSTRUKSI-GLOBAL-ABC'));
  check('prompt: project rules still present', withGlobal.includes('ATURAN-PROJECT-XYZ'));
  const without = buildSystemPrompt(ws, '   ');
  check('prompt: blank global prompt adds no section', !without.includes('GLOBAL USER INSTRUCTIONS'));
}

// ── 3. AMBAGENT.md editor read/write ─────────────────────────────────────────

{
  const ws = path.join(tmp, 'ws-rules');
  fs.mkdirSync(ws, { recursive: true });
  const before = readProjectRulesFile(ws);
  check('rules GET: missing file → exists:false', before.exists === false && before.content === '' && before.maxLength === MAX_RULES_CHARS && before.fileName === 'AMBAGENT.md');

  writeProjectRulesFile(ws, '# Aturan\nPakai bahasa Indonesia.');
  const after = readProjectRulesFile(ws);
  check('rules POST→GET round-trip', after.exists === true && after.content === '# Aturan\nPakai bahasa Indonesia.');

  let threw = false;
  try { writeProjectRulesFile(ws, 'x'.repeat(MAX_RULES_CHARS + 1)); } catch { threw = true; }
  check('rules: oversized content rejected', threw);

  threw = false;
  try { writeProjectRulesFile('relative/path', 'x'); } catch { threw = true; }
  check('rules: non-absolute root rejected', threw);

  // Symlinked AMBAGENT.md must never be written through (skip when the OS
  // refuses symlink creation, e.g. Windows without developer mode).
  const wsLink = path.join(tmp, 'ws-link');
  fs.mkdirSync(wsLink, { recursive: true });
  const outside = path.join(tmp, 'outside.md');
  fs.writeFileSync(outside, 'RAHASIA');
  let linked = false;
  try { fs.symlinkSync(outside, path.join(wsLink, 'AMBAGENT.md')); linked = true; } catch {}
  if (linked) {
    threw = false;
    try { writeProjectRulesFile(wsLink, 'overwrite'); } catch { threw = true; }
    check('rules: symlink target refused', threw && fs.readFileSync(outside, 'utf8') === 'RAHASIA');
  } else {
    console.log('SKIP rules symlink case (OS refused symlink creation)');
  }
}

// ── 4. snapshot stats & cleanup (isolated fixture dir) ───────────────────────

{
  const dir = path.join(tmp, 'snapshots');
  fs.mkdirSync(dir, { recursive: true });
  const DAY = 24 * 60 * 60 * 1000;
  const mk = (ageDays, bytes) => {
    const id = crypto.randomUUID();
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({
      createdAt: new Date(Date.now() - ageDays * DAY).toISOString(),
      projectRoot: tmp, relativePath: 'f.txt', existedBefore: true,
    }));
    fs.writeFileSync(path.join(dir, `${id}.bak`), 'x'.repeat(bytes));
    return id;
  };
  mk(1, 100); mk(2, 200);
  const oldId = mk(30, 300);
  // Decoys that must never be touched.
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'keep me');
  fs.writeFileSync(path.join(dir, 'notauuid.json'), '{}');
  fs.writeFileSync(path.join(dir, 'orphan.bak'), 'orphan');

  const stats = getSnapshotStats({ dir });
  check('stats: counts uuid snapshots only', stats.count === 3, JSON.stringify(stats));
  check('stats: totalBytes sums .json+.bak', stats.totalBytes > 600, String(stats.totalBytes));
  check('stats: retentionDays from settings', stats.retentionDays === 7);

  const expired = cleanupSnapshots({ mode: 'expired', dir });
  check('cleanup expired: deletes only the old one', expired.deletedCount === 1 && expired.remainingCount === 2, JSON.stringify(expired));
  check('cleanup expired: old files gone', !fs.existsSync(path.join(dir, `${oldId}.json`)) && !fs.existsSync(path.join(dir, `${oldId}.bak`)));
  check('cleanup: decoys untouched', fs.existsSync(path.join(dir, 'notes.txt')) && fs.existsSync(path.join(dir, 'notauuid.json')) && fs.existsSync(path.join(dir, 'orphan.bak')));

  const all = cleanupSnapshots({ mode: 'all', dir });
  check('cleanup all: wipes every snapshot', all.deletedCount === 2 && all.remainingCount === 0, JSON.stringify(all));
  check('cleanup all: decoys still untouched', fs.existsSync(path.join(dir, 'notes.txt')) && fs.existsSync(path.join(dir, 'orphan.bak')));
  check('stats after wipe: zero', getSnapshotStats({ dir }).count === 0);

  let threw = false;
  try { cleanupSnapshots({ mode: 'bogus', dir }); } catch { threw = true; }
  check('cleanup: unknown mode rejected', threw);
}

// ── 5. HTTP routes (settings router + sessions confirm gate) ─────────────────

{
  const { settingsRouter } = await import('../src/routes/settings.js');
  const { chatRouter } = await import('../src/routes/chat.js');
  const app = express();
  app.use(express.json());
  app.use('/api', settingsRouter);
  app.use('/api', chatRouter);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const j = async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };

  const got = await j('GET', '/api/settings/app');
  check('GET /settings/app: 200 + full shape', got.status === 200 && got.body.engineMode === 'auto' && typeof got.body.uiPrefs === 'object');

  const posted = await j('POST', '/api/settings/app', { engineMode: 'native', maxToolSteps: 30 });
  check('POST /settings/app: persists patch', posted.status === 200 && posted.body.engineMode === 'native' && posted.body.maxToolSteps === 30);
  const badPost = await j('POST', '/api/settings/app', { maxToolSteps: 999 });
  check('POST /settings/app: invalid → 400', badPost.status === 400 && typeof badPost.body.error === 'string');
  await j('POST', '/api/settings/app', { engineMode: 'auto', maxToolSteps: 25 });

  const tokPost = await j('POST', '/api/settings/app', { maxTokens: 800 });
  check('POST /settings/app: maxTokens persisted', tokPost.status === 200 && tokPost.body.maxTokens === 800, JSON.stringify(tokPost.body.maxTokens));
  const badTok = await j('POST', '/api/settings/app', { maxTokens: 100000 });
  check('POST /settings/app: maxTokens out of range → 400', badTok.status === 400);
  await j('POST', '/api/settings/app', { maxTokens: 4096 });

  // Provider switch: the route persists the new active provider AND drops the
  // cached OpenCode runtime config so the very next turn uses it (no stale
  // provider/model left behind in the spawned server).
  const { getActiveConfig, getProviders } = await import('../src/config/llmConfig.js');
  const { invalidateOpencodeConfig } = await import('../src/agent/opencodeBridge.js');
  const someProvider = getProviders()[0].id;
  const switched = await j('POST', '/api/settings/llm', { activeProvider: someProvider });
  check('POST /settings/llm: active provider updated', switched.status === 200 && switched.body.activeProvider === someProvider, JSON.stringify(switched.body));
  check('POST /settings/llm: getActiveConfig reflects the new provider', getActiveConfig().providerId === someProvider);
  check('bridge: invalidateOpencodeConfig is exported and no-op without a server', typeof invalidateOpencodeConfig === 'function' && (await invalidateOpencodeConfig()) === 0);

  const ws = path.join(tmp, 'ws-http');
  fs.mkdirSync(ws, { recursive: true });
  const rules0 = await j('GET', `/api/settings/project-rules?workspacePath=${encodeURIComponent(ws)}`);
  check('GET project-rules: missing → exists:false', rules0.status === 200 && rules0.body.exists === false && rules0.body.maxLength === 8000);
  const rulesSave = await j('POST', '/api/settings/project-rules', { workspacePath: ws, content: '# HTTP rules' });
  check('POST project-rules: saves file', rulesSave.status === 200 && rulesSave.body.ok === true && fs.readFileSync(path.join(ws, 'AMBAGENT.md'), 'utf8') === '# HTTP rules');
  const rules1 = await j('GET', `/api/settings/project-rules?workspacePath=${encodeURIComponent(ws)}`);
  check('GET project-rules: reads back', rules1.body.exists === true && rules1.body.content === '# HTTP rules');
  const rel = await j('POST', '/api/settings/project-rules', { workspacePath: '../evil', content: 'x' });
  check('POST project-rules: relative path → 400', rel.status === 400);
  const trav = await j('GET', `/api/settings/project-rules?workspacePath=${encodeURIComponent(ws + '/../../evil')}`);
  check('GET project-rules: traversal stays inside resolved dir or 400', trav.status === 400 || trav.body.workspacePath !== path.resolve(ws, '../../evil') || trav.body.exists === false);
  const big = await j('POST', '/api/settings/project-rules', { workspacePath: ws, content: 'x'.repeat(8001) });
  check('POST project-rules: >8000 → 400', big.status === 400);

  const snap = await j('GET', '/api/settings/snapshots');
  check('GET snapshots: stats shape', snap.status === 200 && typeof snap.body.count === 'number' && typeof snap.body.totalBytes === 'number' && typeof snap.body.retentionDays === 'number');
  const badCleanup = await j('POST', '/api/settings/snapshots/cleanup', { mode: 'bogus' });
  check('POST cleanup: unknown mode → 400', badCleanup.status === 400);

  const noConfirm = await j('DELETE', '/api/sessions', {});
  check('DELETE /sessions without confirm → 400', noConfirm.status === 400 && /konfirmasi/i.test(noConfirm.body.error || ''));
  const wrongConfirm = await j('DELETE', '/api/sessions', { confirm: 'yes' });
  check('DELETE /sessions confirm must be true', wrongConfirm.status === 400);

  await new Promise((resolve) => server.close(resolve));
}

// ── 6. OpenCode bridge: maxToolSteps + global prompt (stub server) ───────────

{
  const { startStub } = await import('./lib/opencode-stub.mjs');
  const stub = await startStub();
  process.env.OPENCODE_SERVER_URL = stub.url;
  process.env.OPENCODE_TURN_TIMEOUT_MS = '15000';
  const { runOpencodeTurn, closeOpencodeServers } = await import('../src/agent/opencodeBridge.js');

  const ws = path.join(tmp, 'ws-oc');
  fs.mkdirSync(ws, { recursive: true });
  fs.writeFileSync(path.join(ws, 'AMBAGENT.md'), 'ATURAN-OC-123');

  // Script: 8 tool calls, no final text. Limit 5 must stop the turn cleanly.
  let firstPromptBody = null;
  stub.scripts.push(async ({ body, send, toolCalled, toolSuccess, idle }) => {
    firstPromptBody = body;
    for (let i = 0; i < 8; i++) {
      for (const ev of toolCalled('read', `call-${i}`, { filePath: path.join(ws, 'f.txt') })) send(ev);
      send(toolSuccess(`call-${i}`, 'isi file'));
      await new Promise((r) => setTimeout(r, 10));
    }
    send(idle());
  });

  const events = [];
  const out = await runOpencodeTurn({
    message: 'baca semua',
    projectRoot: ws,
    emit: (type, data) => events.push({ type, data }),
    waitForApproval: async () => ({ approved: false }),
    approvalMode: 'off',
    sessionId: null,
    maxToolSteps: 5,
    globalSystemPrompt: 'GLOBAL-OC-456',
  });

  const limit = events.find((e) => e.type === 'iteration_limit');
  check('bridge: iteration_limit emitted at the cap', Boolean(limit) && limit.data.iterations === 5, JSON.stringify(limit?.data ?? null));
  check('bridge: stops counting at maxToolSteps', out.toolCalls.length === 5, String(out.toolCalls.length));
  check('bridge: tidy limit message kept as answer', /Batas langkah tool tercapai \(5x\)/.test(out.text), out.text.slice(0, 80));
  check('bridge: not flagged as client abort', out.aborted === false);
  check('bridge: global prompt forwarded on first turn', typeof firstPromptBody?.text === 'string' && firstPromptBody.text.includes('GLOBAL-OC-456'));
  check('bridge: AMBAGENT.md still forwarded', firstPromptBody.text.includes('ATURAN-OC-123'));

  await closeOpencodeServers();
  await stub.close();
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);