/**
 * Self-test: runAgentLoop must exit quietly (no error event, no error bubble)
 * when its AbortSignal fires, and must not persist an error message.
 */

// Keep the real backend/data/llm-settings.json untouched: redirect persisted
// settings to a throwaway file before llmConfig is imported.
import fs from 'fs';
import os from 'os';
import path from 'path';
const tmpSettings = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-abort-'));
process.env.LLM_SETTINGS_FILE = path.join(tmpSettings, 'llm-settings.json');

const fails = [];
const check = (label, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? ' :: ' + extra : ''}`);
  if (!ok) fails.push(label);
};

// Point the LLM at a stub that never answers, so only abort ends the loop.
import http from 'http';
const server = http.createServer(() => { /* hold the connection open */ });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
process.env.GROQ_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
process.env.GROQ_API_KEY = 'test';

const { runAgentLoop } = await import('../src/agent/agentLoop.js');
const { saveSettings, getPublicSettings } = await import('../src/config/llmConfig.js');
const before = getPublicSettings();
saveSettings({ activeProvider: 'groq', activeModel: 'stub-model', apiKeys: { groq: 'test' } });

const events = [];
const controller = new AbortController();

const run = runAgentLoop({
  message: 'halo',
  projectRoot: process.cwd(),
  emit: (type, data) => events.push({ type, data }),
  waitForApproval: async () => ({ approved: false }),
  history: [],
  sessionId: null,
  signal: controller.signal,
});

await new Promise((r) => setTimeout(r, 400));
controller.abort();

let threw = null;
try { await run; } catch (err) { threw = err; }

check('aborted loop resolves without throwing', threw === null, threw?.message || '');
check('no error event emitted', !events.some((e) => e.type === 'error'), JSON.stringify(events.filter(e => e.type === 'error')));
check('did emit thinking before abort', events.some((e) => e.type === 'thinking'));

// Pre-aborted: must return before making any LLM call.
const events2 = [];
const pre = new AbortController();
pre.abort();
await runAgentLoop({
  message: 'halo lagi',
  projectRoot: process.cwd(),
  emit: (type, data) => events2.push({ type, data }),
  waitForApproval: async () => ({ approved: false }),
  history: [],
  signal: pre.signal,
});
check('pre-aborted loop skips straight out', events2.length === 0, `${events2.length} events`);

saveSettings({
  activeProvider: before.activeProvider,
  activeModel: before.activeModel,
});

server.close();
console.log(fails.length === 0 ? '\nALL PASS' : `\nFAILURES: ${fails.join(', ')}`);
process.exit(fails.length === 0 ? 0 : 1);
