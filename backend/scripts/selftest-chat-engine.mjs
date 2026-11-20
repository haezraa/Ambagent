/**
 * scripts/selftest-chat-engine.mjs
 * --------------------------------
 * Route-level check of the hybrid engine in `src/routes/chat.js`: the real
 * express router serves `POST /api/chat` over HTTP against a stub OpenCode
 * server, and the approval round trip goes through `POST /api/approval` exactly
 * like the UI does.
 *
 * Run: node scripts/selftest-chat-engine.mjs
 */

import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { startStub } from './lib/opencode-stub.mjs';

let failures = 0;
function check(label, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
}

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-chat-'));
const target = path.join(workspace, 'note.txt');
const ORIGINAL = 'ligne un\nligne deux\nligne trois\n';
const EDITED = 'ligne un\nligne deux modifiee\nligne trois\n';

const stub = await startStub();
process.env.OPENCODE_SERVER_URL = stub.url;
process.env.OPENCODE_TURN_TIMEOUT_MS = '15000';

const { chatRouter } = await import(new URL('../src/routes/chat.js', import.meta.url).href);
const { isOpencodeAvailable, closeOpencodeServers } = await import(
  new URL('../src/agent/opencodeBridge.js', import.meta.url).href
);

const app = express();
app.use(express.json());
app.use('/api', chatRouter);
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;

/** Post a chat message and read the SSE stream (`event:` + `data:` frames). */
const chat = async (body, { onEvent, signal } = {}) => {
  const res = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const events = [];
  let buffer = '';
  try {
    for await (const chunk of res.body) {
      buffer += Buffer.from(chunk).toString('utf8');
      let idx;
      while ((idx = buffer.indexOf('\n\n')) !== -1) {
        const lines = buffer.slice(0, idx).split('\n');
        buffer = buffer.slice(idx + 2);
        const type = lines.find((l) => l.startsWith('event: '))?.slice(7);
        if (!type) continue;
        const data = lines.find((l) => l.startsWith('data: '))?.slice(6) ?? '{}';
        const event = { type, data: JSON.parse(data) };
        events.push(event);
        await onEvent?.(event, events);
      }
    }
  } catch (err) {
    if (err.name !== 'AbortError') throw err;   // deliberate abort once asserted
  }
  return { status: res.status, events };
};

const find = (events, type) => events.find((e) => e.type === type);

/** The native loop's own thinking marker (the bridge's reads "OpenCode agent:"). */
const nativeMarker = (e) => e.type === 'thinking' && /Reasoning about the problem/.test(e.data?.content || '');

// ── 1. engine=opencode: text, approval via POST /api/approval, diff, done ────
let approvalPosted = null;
stub.scripts.push(stub.editScript({ file: target, original: ORIGINAL, edited: EDITED }));

const run = await chat(
  { message: 'perbaiki file note.txt', projectPath: workspace, engine: 'opencode', approvalMode: 'manual' },
  {
    onEvent: async (event) => {
      if (event.type !== 'approval_required') return;
      const res = await fetch(`${base}/api/approval`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId: event.data.requestId, approved: true }),
      });
      approvalPosted = { status: res.status, body: await res.json() };
    },
  },
);

check('route: HTTP 200 + SSE stream', run.status === 200, String(run.status));
check('route: SSE emits event/data frames', run.events.length > 0, String(run.events.length));
check('route: approval_required carries a requestId', typeof find(run.events, 'approval_required')?.data.requestId === 'string', JSON.stringify(find(run.events, 'approval_required')?.data ?? null));
check('route: POST /api/approval accepted', approvalPosted?.status === 200 && approvalPosted?.body?.ok === true, JSON.stringify(approvalPosted));
check('route: approved permission reaches the agent as "once"', stub.replies[0]?.decision === 'once', JSON.stringify(stub.replies[0]));

const routeDiff = find(run.events, 'tool_result')?.data?.result?.diff;
check('route: diff card reaches the UI payload', Boolean(routeDiff) && routeDiff.addedLines === 1, JSON.stringify(routeDiff ?? null).slice(0, 100));
check('route: tokens stream the answer text', run.events.filter((e) => e.type === 'token').map((e) => e.data.content).join('') === 'Saya akan memperbaiki file itu.');
check('route: done event closes the turn', find(run.events, 'done')?.data?.fullContent === 'Saya akan memperbaiki file itu.');
check('route: applied edit on disk', fs.readFileSync(target, 'utf8') === EDITED);

// ── 2. engine=native keeps the old path selectable ──────────────────────────
stub.scripts.length = 0;
const repliesBeforeNative = stub.replies.length;
const native = await chat({ message: 'halo', projectPath: workspace, engine: 'native' });
check('route: engine=native does not touch OpenCode', stub.scripts.length === 0 && stub.replies.length === repliesBeforeNative);
check('route: engine=native still answers over SSE (provider error is fine)', native.status === 200 && native.events.some((e) => ['error', 'thinking', 'token', 'done'].includes(e.type)), native.events.map((e) => e.type).join(','));

// ── 3. Turn failure after a healthy probe: the native loop takes over ────────
process.env.STUB_FAIL_PROMPT = '1';
const abortFallback = new AbortController();
const fallback = await chat({ message: 'halo', projectPath: workspace }, {
  signal: abortFallback.signal,
  // Stop the stream as soon as the native loop announces itself: the point is
  // that it ran, not what the configured provider answers (and that would be a
  // real, paid API call).
  onEvent: (e) => { if (nativeMarker(e)) abortFallback.abort(); },
});
delete process.env.STUB_FAIL_PROMPT;
check('route: broken OpenCode turn falls back to the native loop',
  fallback.events.some(nativeMarker), fallback.events.map((e) => e.type).join(','));
check('route: fallback keeps the turn alive (no error event before the native loop)',
  !fallback.events.some((e) => e.type === 'error'), fallback.events.map((e) => e.type).join(','));

// ── 4. OpenCode down entirely: explicit engine still reports it ──────────────
await stub.close();
const dead = await chat({ message: 'halo', projectPath: workspace, engine: 'opencode' });
check('route: dead OpenCode server surfaces an SSE error (HTTP stays 200)', dead.status === 200 && dead.events.some((e) => e.type === 'error'), dead.events.map((e) => e.type).join(','));

const afterDeath = await isOpencodeAvailable(workspace);
check('route: dead server handle is evicted for the next turn', afterDeath.available === false, afterDeath.reason);

// ── Teardown ────────────────────────────────────────────────────────────────
await closeOpencodeServers();
await new Promise((resolve) => server.close(resolve));
fs.rmSync(workspace, { recursive: true, force: true });

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
