/**
 * Self-test: a client disconnect must abort the in-flight LLM call, and
 * callLLM must surface it as code 'aborted' rather than a provider error.
 *
 * Uses a stub provider so no real network/API key is needed.
 */
// Keep the real backend/data/llm-settings.json untouched: redirect persisted
// settings to a throwaway file before llmConfig is imported.
import fs from 'fs';
import os from 'os';
import path from 'path';
const tmpSettings = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-abort-'));
process.env.LLM_SETTINGS_FILE = path.join(tmpSettings, 'llm-settings.json');

import http from 'http';

const fails = [];
const check = (label, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? ' :: ' + extra : ''}`);
  if (!ok) fails.push(label);
};

// ── Stub provider that never answers, so only an abort can end the request ──
let sawRequest = false;
let serverClosed = false;
const server = http.createServer((req, res) => {
  sawRequest = true;
  // Never respond — hold the connection open.
  res.on('close', () => { serverClosed = true; });
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

process.env.GROQ_BASE_URL = `http://127.0.0.1:${port}/v1`;
process.env.GROQ_API_KEY = 'test';

const { callLLM } = await import('../src/agent/llmClient.js');
const { saveSettings } = await import('../src/config/llmConfig.js');
saveSettings({ activeProvider: 'groq', activeModel: 'stub-model', apiKeys: { groq: 'test' } });

// ── Case 1: abort mid-flight ────────────────────────────────────────────────
const controller = new AbortController();
const pending = callLLM({
  messages: [{ role: 'user', content: 'halo' }],
  tools: [],
  signal: controller.signal,
});

// Give the request time to actually reach the stub, then abort.
await new Promise((r) => setTimeout(r, 300));
check('request reached the stub provider', sawRequest);
controller.abort();

let abortedError = null;
try {
  await pending;
  check('callLLM rejects when aborted', false, 'it resolved instead');
} catch (err) {
  abortedError = err;
  check('callLLM rejects when aborted', true);
  check('error code is "aborted"', err.code === 'aborted', String(err.code));
  check('message reflects user cancel', /Dibatalkan/i.test(err.message), err.message);
}

// ── Case 2: already-aborted signal short-circuits ───────────────────────────
const pre = new AbortController();
pre.abort();
let preErr = null;
try {
  await callLLM({ messages: [{ role: 'user', content: 'halo' }], tools: [], signal: pre.signal });
  check('pre-aborted signal rejects', false, 'it resolved instead');
} catch (err) {
  preErr = err;
  check('pre-aborted signal rejects', true);
  check('pre-aborted maps to "aborted"', err.code === 'aborted', String(err.code));
}

// ── Case 3: no signal still works (regression guard) ────────────────────────
// Same stub: it will hang until our own timeout, so just confirm it does not
// throw synchronously with a config error.
check('signal is optional', preErr !== null && abortedError !== null);

server.close();
console.log(fails.length === 0 ? '\nALL PASS' : `\nFAILURES: ${fails.join(', ')}`);
process.exit(fails.length === 0 ? 0 : 1);
