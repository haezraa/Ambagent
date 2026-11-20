/**
 * scripts/selftest-opencode-bridge.mjs
 * ------------------------------------
 * End-to-end check of `src/agent/opencodeBridge.js`.
 *
 * The bridge talks to a live OpenCode server over HTTP + SSE, so this test
 * stands up `scripts/lib/opencode-stub.mjs` (same protocol) and points the
 * bridge at it through OPENCODE_SERVER_URL. The real `@opencode-ai/sdk` client
 * is used throughout — only the server behind it is scripted.
 *
 * Run: node scripts/selftest-opencode-bridge.mjs
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startStub } from './lib/opencode-stub.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKEND = path.resolve(HERE, '..');

let failures = 0;
function check(label, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
}

// ── Fixture workspace ────────────────────────────────────────────────────────
const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-bridge-'));
const target = path.join(workspace, 'note.txt');
const ORIGINAL = 'ligne un\nligne deux\nligne trois\n';
const EDITED = 'ligne un\nligne deux modifiee\nligne trois\n';

const stub = await startStub();
process.env.OPENCODE_SERVER_URL = stub.url;
process.env.OPENCODE_TURN_TIMEOUT_MS = '8000';

const { runOpencodeTurn, isOpencodeAvailable, closeOpencodeServers } = await import(
  new URL('../src/agent/opencodeBridge.js', import.meta.url).href
);
const { restoreSnapshot } = await import(
  new URL('../src/utils/snapshots.js', import.meta.url).href
);

const readiness = await isOpencodeAvailable(workspace);
check('bridge reports OpenCode available against the stub', readiness.available === true, readiness.reason || '');

/** Collect every SSE event a turn emits, with a chat.js-style approval hook. */
const runTurn = async ({ script, approvalMode, approve = true }) => {
  const events = [];
  const approvals = [];

  stub.scripts.push(script);
  stub.replies.length = 0;

  const out = await runOpencodeTurn({
    message: 'perbaiki file note.txt',
    projectRoot: workspace,
    emit: (type, data) => events.push({ type, data }),
    waitForApproval: async (requestId, guardAction, description, args) => {
      approvals.push({ requestId, action: guardAction, description, args });
      // chat.js emits `approval_required` itself while it waits on the UI.
      events.push({ type: 'approval_required', data: { action: guardAction, description, args, requestId } });
      return { approved: approve };
    },
    approvalMode,
    sessionId: `ambagent-${approvalMode}-${approve}`,
  });
  return { events, approvals, out };
};

const types = (events) => events.map((e) => e.type);
const find = (events, type) => events.find((e) => e.type === type);
const text = (events) => events.filter((e) => e.type === 'token').map((e) => e.data.content).join('');

const editScript = stub.editScript({ file: target, original: ORIGINAL, edited: EDITED });

// ── 1. manual mode, approved: full edit round trip ───────────────────────────
const manual = await runTurn({ script: editScript, approvalMode: 'manual' });

check('manual: thinking emitted first', types(manual.events)[0] === 'thinking', types(manual.events).join(','));
check('manual: text streamed as token events', text(manual.events) === 'Saya akan memperbaiki file itu.', text(manual.events));
check('manual: approval_required emitted', Boolean(find(manual.events, 'approval_required')));
check('manual: approval mapped to guardrail tool edit_file', manual.approvals[0]?.action === 'edit_file', manual.approvals[0]?.action);
check('manual: approval carries the edited path', manual.approvals[0]?.args?.path === target, manual.approvals[0]?.args?.path);
check('manual: permission answered with "once"', stub.replies[0]?.decision === 'once', JSON.stringify(stub.replies[0]));

const diff = find(manual.events, 'tool_result')?.data.result?.diff;
check('manual: tool_call emitted with edit_file', find(manual.events, 'tool_call')?.data.tool === 'edit_file');
check('manual: diff card attached to tool_result', Boolean(diff), JSON.stringify(diff ?? null).slice(0, 120));
check('manual: diff counts one added + one removed line', diff?.addedLines === 1 && diff?.removedLines === 1, `+${diff?.addedLines} -${diff?.removedLines}`);
check('manual: diff carries a restorable snapshotId', typeof diff?.snapshotId === 'string' && diff.snapshotId.length === 36, String(diff?.snapshotId));
check('manual: diff filePath is workspace-relative', diff?.filePath === 'note.txt', String(diff?.filePath));
check('manual: done carries the full answer', find(manual.events, 'done')?.data.fullContent === 'Saya akan memperbaiki file itu.');
check('manual: turn returns text + tool trace for persistence', manual.out.text === 'Saya akan memperbaiki file itu.' && manual.out.toolCalls.length === 1 && manual.out.toolResults.length === 1);

const snapshotMeta = path.join(BACKEND, 'data', 'snapshots', `${diff?.snapshotId}.json`);
const snapshotBak = path.join(BACKEND, 'data', 'snapshots', `${diff?.snapshotId}.bak`);
check('manual: snapshot written before the write', fs.existsSync(snapshotMeta) && fs.existsSync(snapshotBak));
check('manual: snapshot holds the previous content', fs.existsSync(snapshotBak) && fs.readFileSync(snapshotBak, 'utf8') === ORIGINAL);

const restored = await restoreSnapshot(diff?.snapshotId);
check('manual: restore API undoes the edit', !restored?.error && fs.readFileSync(target, 'utf8') === ORIGINAL, JSON.stringify(restored).slice(0, 120));

// ── 2. manual mode, rejected ────────────────────────────────────────────────
const rejected = await runTurn({ script: editScript, approvalMode: 'manual', approve: false });
check('rejected: approval_required emitted', Boolean(find(rejected.events, 'approval_required')));
check('rejected: permission answered with "reject"', stub.replies[0]?.decision === 'reject', JSON.stringify(stub.replies[0]));
check('rejected: file left untouched', fs.readFileSync(target, 'utf8') === ORIGINAL);
check('rejected: no diff card emitted', !find(rejected.events, 'tool_result'));

// ── 3. smart mode: auto-approved, silence from the guardrail ────────────────
const smart = await runTurn({ script: editScript, approvalMode: 'smart' });
check('smart: file edit auto-approved without asking', !find(smart.events, 'approval_required') && smart.approvals.length === 0);
check('smart: permission answered with "once"', stub.replies[0]?.decision === 'once', JSON.stringify(stub.replies[0]));
check('smart: diff card still produced', Boolean(find(smart.events, 'tool_result')?.data.result?.diff));

// ── 4. off mode: execute immediately ────────────────────────────────────────
const off = await runTurn({ script: editScript, approvalMode: 'off' });
check('off: no approval prompt', !find(off.events, 'approval_required'));
check('off: permission answered with "once"', stub.replies[0]?.decision === 'once');

// ── 5. smart mode + destructive bash: guardrail still asks ──────────────────
const bash = await runTurn({ script: stub.shellScript('rm -rf build'), approvalMode: 'smart' });
const bashApproval = find(bash.events, 'approval_required');
check('smart+rm: approval_required emitted', Boolean(bashApproval));
check('smart+rm: mapped to run_terminal', bashApproval?.data.action === 'run_terminal', JSON.stringify(bashApproval?.data));
check('smart+rm: command forwarded to the guardrail', bashApproval?.data.args?.command === 'rm -rf build');

// ── Teardown ────────────────────────────────────────────────────────────────
await closeOpencodeServers();
await stub.close();
fs.rmSync(workspace, { recursive: true, force: true });

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
