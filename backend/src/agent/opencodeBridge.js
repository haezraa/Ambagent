/**
 * src/agent/opencodeBridge.js
 * ---------------------------
 * OpenCode (`@opencode-ai/sdk`) as an alternative Ambagent agent engine.
 *
 * Contract: it emits exactly the SSE events `agentLoop.js` emits, with the same
 * payload shapes, so neither the frontend (`useChat.js`, `InlineDiffCard.jsx`)
 * nor the `/api/chat` route changes behaviour:
 *
 *   thinking {content} · tool_call {tool,args} · tool_result {tool,result,error?}
 *   approval_required {action,description,args,requestId} · token {content}
 *   done {fullContent} · error {message}
 *
 * Responsibilities split:
 *   - OpenCode owns the loop, the model call and its own built-in tools.
 *   - Ambagent keeps the guardrail policy (`enforcer.js`), the pre-write
 *     snapshots (`snapshots.js`) and the `+N −M` diff card.
 *
 * One OpenCode server per workspace (projectRoot) is reused across turns; the
 * Ambagent session id maps to an OpenCode session created on its first turn.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createOpencodeClient } from '@opencode-ai/sdk/v2';
import { fileURLToPath } from 'node:url';

import { getActiveConfig, resolveRequestConfig } from '../config/llmConfig.js';
import { resolveUploadPath } from '../config/uploads.js';
import { loadProjectRules } from '../utils/projectRules.js';
import { checkAction, validatePath, resolveApprovalMode } from '../guardrails/enforcer.js';
import { buildLineDiff } from '../utils/diff.js';
import { createSnapshot } from '../utils/snapshots.js';
import { sanitizeEngineText } from '../utils/engineText.js';

/**
 * OpenCode built-in tool name → Ambagent guardrail tool name.
 *
 * v2 names the terminal tool `shell` (v1 called it `bash`) and the file tools
 * `read`/`write`/`edit`/`list`/`glob`/`grep` — verified against a live
 * `opencode serve` 2.2.0 by reading every `session.tool.input.started` frame.
 */
const GUARD_TOOL = {
  write    : 'write_file',
  edit     : 'edit_file',
  patch    : 'edit_file',
  multiedit: 'edit_file',
  shell    : 'run_terminal',
  bash     : 'run_terminal',   // older servers
  read     : 'read_file',
  glob     : 'search_files',
  grep     : 'search_in_files',
  list     : 'list_directory',
  // Local MCP server registered by this bridge (see `buildServerConfig`). The
  // engine names MCP tools `<server>_<tool>` in traces (`websearch_websearch`,
  // read from real rows in MySQL), and `mcp__<server>__<tool>` in permission
  // ids — both must fold back to the shared guardrail name.
  websearch_websearch: 'websearch',
  'mcp__websearch__websearch': 'websearch',
};

/** The local MCP server that gives the engine `websearch` without an API key. */
const WEBSEARCH_MCP_SCRIPT = fileURLToPath(new URL('../mcp/websearchMcp.js', import.meta.url));
const WEBSEARCH_MCP_SERVER = 'websearch';
/**
 * Permission ids name an MCP tool `mcp__<server>__<tool>`; the model-facing tool
 * name the engine actually emits is `<server>_<tool>` (`websearch_websearch`).
 * Both are handled — the permission dict needs the former, the trace the latter.
 */
const MCP_WEBSEARCH_TOOL_ID = `mcp__${WEBSEARCH_MCP_SERVER}__websearch`;



/** Tools whose target file is snapshotted so the UI can offer "Pulihkan". */
const SNAPSHOT_TOOLS = new Set(['write_file', 'edit_file', 'delete_file']);

const STARTUP_TIMEOUT_MS = Number(process.env.OPENCODE_STARTUP_TIMEOUT_MS || 30000);
/** Watchdog: a turn that never reaches `session.idle` must not hang the SSE. */
const TURN_TIMEOUT_MS = Number(process.env.OPENCODE_TURN_TIMEOUT_MS || 30 * 60 * 1000);

/** projectRoot → { root, url, close, client, model, sessions, turns } */
const servers = new Map();

// ── Server lifecycle ─────────────────────────────────────────────────────────

/**
 * Declare the Ambagent provider to OpenCode.
 *
 * OpenCode keeps its own provider registry, so the configured base URL + key are
 * registered as one OpenAI-compatible provider instead of guessing which
 * built-in provider id matches `llm-settings.json`.
 */
export function buildServerConfig({ network = 'ask' } = {}) {
  const { providerId, model } = getActiveConfig();
  const req = resolveRequestConfig({ providerId, model });
  if (!req.ok) throw new Error(req.error || `Konfigurasi provider "${providerId}" tidak valid.`);

  const mcpServers = {};
  if (fs.existsSync(WEBSEARCH_MCP_SCRIPT)) {
    mcpServers[WEBSEARCH_MCP_SERVER] = {
      type       : 'local',
      command    : [process.execPath, WEBSEARCH_MCP_SCRIPT],
      environment: {},
      // Default true wraps MCP tools behind the Code Mode interpreter, so no
      // `websearch_websearch` tool reaches the model — it must be a plain
      // callable tool for the model to call it by name.
      codemode   : false,
      // One search hops across up to four providers; the 5 s engine default
      // would abort the first slow one before the fallbacks are tried.
      timeout    : 20000,
    };
  }

  return {
    config: {
      // Schema shape (2.4.5): `mcp: { timeout, servers: { <name>: LocalConfig } }`.
      mcp: { servers: mcpServers },
      provider: {
        [providerId]: {
          npm     : '@ai-sdk/openai-compatible',
          name    : 'Ambagent',
          options : { baseURL: req.baseUrl, apiKey: req.apiKey || 'no-key' },
          models  : { [req.model]: { name: req.model } },
        },
      },
      model      : `${providerId}/${req.model}`,
      // Always 'ask': the permission event is the hook Ambagent uses to snapshot
      // the file and to apply `manual`/`smart`/`off` itself.
      //
      // Web tools are the exception — their owner is `enforcer.checkAction`, and a
      // per-mode policy set here keeps one engine process per policy instead of
      // pushing a needless question through the SSE stream on every lookup.
      //
      // `websearch` stays 'deny' on purpose: the engine's own search tool asks the
      // user to pick a search provider and throws "Web search cancelled" after a
      // minute, because there is nobody to answer that prompt in this bridge.
      // Search reaches the model through the local MCP server below instead.
      permission : {
        edit                      : 'ask',
        bash                      : 'ask',
        webfetch                  : network,
        websearch                 : 'deny',
        [MCP_WEBSEARCH_TOOL_ID]   : network,
      },
      // The MCP server itself is registered in `mcp.servers` above.
      // ponytail: no `logLevel` — the SDK forwards it verbatim as --log-level and
      // the released CLI only accepts lowercase values, which aborts the launch.
    },
    modelRef: `${providerId}/${req.model}`,
  };
}

/**
 * The password `opencode serve` protects every `/api/*` route with (HTTP Basic,
 * user `opencode`). Ours when we spawn the server, the existing one when we are
 * pointed at a server someone else started.
 */
function serverPassword() {
  return process.env.OPENCODE_SERVER_PASSWORD || crypto.randomBytes(16).toString('hex');
}

/**
 * Spawn `opencode serve` ourselves.
 *
 * The SDK's own `createOpencodeServer` only accepts the stdout line
 * `opencode server listening …`, while the released CLI v2 prints
 * `server listening on http://…` — it waits for a line that never comes and
 * times out. It never reads the `server password …` line either.
 */
function spawnOpencodeServer(projectRoot, config, password) {
  return new Promise((resolve, reject) => {
    const bin = process.env.OPENCODE_BIN || 'opencode';
    const child = spawn(bin, ['serve', '--hostname=127.0.0.1', '--port=0'], {
      // The server's own `cwd` IS its workspace (`/api/location` reports it), so
      // one server per workspace keeps every turn inside its own projectRoot.
      cwd      : projectRoot,
      env      : { ...process.env, PATH: childPath(), OPENCODE_SERVER_PASSWORD: password, OPENCODE_CONFIG_CONTENT: JSON.stringify(config) },
      shell    : process.platform === 'win32',
      windowsHide: true,
      stdio    : ['ignore', 'pipe', 'pipe'],
    });

    let settled = false;
    let stderr = '';
    const finish = (fn) => { if (!settled) { settled = true; clearTimeout(timer); fn(); } };
    const timer = setTimeout(() => {
      finish(() => {
        try { child.kill(); } catch { /* already gone */ }
        reject(new Error(`opencode serve tidak siap dalam ${STARTUP_TIMEOUT_MS}ms${stderr ? `: ${stderr.slice(-300)}` : ''}`));
      });
    }, STARTUP_TIMEOUT_MS);

    const onLine = (line) => {
      // `server password <pw>` is only printed when we did not set the env var.
      const pwLine = line.match(/server password\s+(\S+)/i);
      if (pwLine) password = pwLine[1];
      const url = line.match(/listening on (https?:\/\/\S+)/i);
      if (url) {
        return finish(() => resolve({
          url: url[1].replace(/\/$/, ''),
          password,
          close: () => { try { child.kill(); } catch { /* already gone */ } },
        }));
      }
    };

    const feed = (buf) => {
      for (const line of buf.toString().split('\n')) if (line.trim()) onLine(line.trim());
    };

    child.stdout.on('data', feed);
    child.stderr.on('data', (buf) => { stderr += buf.toString(); feed(buf); });
    child.on('error', (err) => finish(() => reject(new Error(`opencode serve gagal dijalankan: ${err.message}`))));
    child.on('exit', (code) => finish(() => reject(new Error(`opencode serve keluar dengan kode ${code}${stderr ? `: ${stderr.slice(-300)}` : ''}`))));
  });
}

/**
 * `PATH` for the server, minus Windows' `WindowsApps` stub dirs.
 * A `git` resolved there is an AppContainer alias the child cannot spawn
 * (`EPERM: uv_spawn`), which makes `opencode serve` fail every project route.
 */
function childPath() {
  const sep = process.platform === 'win32' ? ';' : ':';
  return (process.env.PATH || '').split(sep).filter((p) => !/windowsapps/i.test(p)).join(sep);
}

/** HTTP Basic header for a spawned server (v2 protects every `/api/*` route). */
function authHeaders(server) {
  return server.password
    ? { Authorization: `Basic ${Buffer.from(`opencode:${server.password}`).toString('base64')}` }
    : {};
}

/** Raw POST for the routes the generated SDK cannot express (see call sites). */
async function ocPost(server, pathname, body) {
  const res = await fetch(`${server.url}${pathname}`, {
    method : 'POST',
    headers: { 'content-type': 'application/json', ...authHeaders(server) },
    body   : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`OpenCode ${pathname} → ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json().catch(() => ({}));
}

/**
 * One server per workspace, started on first use and reused afterwards.
 * `OPENCODE_SERVER_URL` points the bridge at an already-running server
 * (shared daemon, or a stub in the self-test) instead of spawning one.
 */
async function ensureServer(projectRoot, approvalMode = 'manual') {
  const root = path.resolve(projectRoot);
  // The web-tool permission is baked into the engine config at spawn time.
  // An approval-mode change that flips the policy respawns that workspace's
  // server once; `smart` and `off` share the permissive policy and never do.
  const network = networkPermission(approvalMode);
  const cached = servers.get(root);
  if (cached?.ready && cached.network !== network) {
    dropServer(cached);
  } else if (cached?.starting) {
    return cached.starting;
  }

  let server = servers.get(root);
  if (server?.ready) return server;
  if (server?.starting) return server.starting;

  const entry = { root, network, sessions: new Map(), turns: new Map(), ready: false };

  entry.starting = (async () => {
    const external = (process.env.OPENCODE_SERVER_URL || '').trim();
    const { config, modelRef } = buildServerConfig({ network });

    if (external) {
      entry.url = external;
      entry.password = process.env.OPENCODE_SERVER_PASSWORD || '';
      entry.close = () => {};
    } else {
      entry.password = serverPassword();
      const started = await spawnOpencodeServer(root, config, entry.password);
      entry.url = started.url;
      entry.password = started.password;
      entry.close = started.close;
    }

    entry.model = modelRef;
    entry.client = createOpencodeClient({
      baseUrl: entry.url,
      headers: authHeaders(entry),
      directory: root,
    });

    // Health probe: a server that boots but cannot answer its own location route
    // would only fail later, mid-turn, after the browser saw a partial stream.
    // (A missing/incorrect password shows up here as 401 too.)
    const probe = await entry.client.v2.location.get({ location: { directory: root } });
    if (probe.error) {
      throw new Error(`OpenCode server di ${entry.url} menolak /api/location: ${JSON.stringify(probe.error).slice(0, 200)}`);
    }

    entry.ready = true;
    startEventPump(entry);
    console.log(`[OpencodeBridge] Server siap untuk ${root} → ${entry.url} (model ${entry.model})`);
    return entry;
  })();

  servers.set(root, entry);

  try {
    return await entry.starting;
  } catch (err) {
    servers.delete(root);
    try { entry.close?.(); } catch { /* already gone */ }
    throw err;
  }
}

/** `webfetch`/`websearch` are asked for in `manual`, silent in `smart`/`off`. */
function networkPermission(approvalMode) {
  return resolveApprovalMode(approvalMode) === 'manual' ? 'ask' : 'allow';
}

/** Drop one workspace's server handle so the next turn respawns it. */
function dropServer(entry) {
  if (!entry) return;
  servers.delete(entry.root);
  try { entry.close?.(); } catch { /* already gone */ }
}

/** Cheap readiness check used by `chat.js` before choosing the engine. */
export async function isOpencodeAvailable(projectRoot) {
  try {
    await ensureServer(projectRoot);
    return { available: true };
  } catch (err) {
    return { available: false, reason: err.message };
  }
}

/** Stop every spawned server (shutdown + self-test teardown). */
export async function closeOpencodeServers() {
  for (const entry of servers.values()) {
    try { entry.close?.(); } catch { /* already gone */ }
  }
  servers.clear();
}

/**
 * Drop the cached runtime config so the next turn picks up fresh settings.
 *
 * An OpenCode server bakes the active provider/model into `OPENCODE_CONFIG_CONTENT`
 * at spawn time (see `buildServerConfig`), so after the user saves a new
 * provider/model the old server would keep answering with the previous one.
 * Closing it forces `ensureServer` to respawn with the newly saved config.
 */
export async function invalidateOpencodeConfig() {
  const count = servers.size;
  await closeOpencodeServers();
  if (count > 0) console.log(`[OpencodeBridge] Runtime config invalidated — ${count} server ditutup, akan dibuat ulang dengan konfigurasi terbaru.`);
  return count;
}

// ── Event pump: one subscription per server, fanned out per session ──────────

function startEventPump(server) {
  server.pump = (async () => {
    const { stream } = await server.client.v2.event.subscribe();
    for await (const event of stream) {
      const sessionID = eventSessionId(event);
      const turn = sessionID ? server.turns.get(sessionID) : null;
      if (turn) {
        // Serialise per turn: a `tool_result` (which re-reads the file for its
        // diff) must be emitted before the trailing `session.idle` resolves the
        // turn, and turns must not block each other.
        turn.queue = turn.queue
          .then(() => handleEvent(turn, event))
          .catch((err) => console.warn('[OpencodeBridge] Event handler failed:', err.message));
      } else if (event?.type === 'server.connected') {
        console.log(`[OpencodeBridge] Event stream aktif (${server.url}).`);
      }
    }
  })().catch((err) => {
    console.warn(`[OpencodeBridge] Event stream berhenti: ${err.message}`);
  });
}

/** The session an event belongs to (v2 puts it at `data.sessionID`). */
function eventSessionId(event) {
  return event?.data?.sessionID || null;
}

// ── Turn ─────────────────────────────────────────────────────────────────────

/**
 * Run one user turn through OpenCode.
 *
 * @returns {Promise<{ text: string, toolCalls: Array<{name,args}>, toolResults: Array<object>, aborted: boolean }>}
 *          `toolCalls`/`toolResults` are shaped for `saveRawMessage` so a reload
 *          rebuilds the same trace + diff cards the native engine persists.
 */
export async function runOpencodeTurn({
  message, images = [], projectRoot, emit, waitForApproval,
  approvalMode = 'manual', signal, sessionId,
  maxToolSteps, globalSystemPrompt = '', maxTokens,
}) {
  const root = path.resolve(projectRoot);
  let server;
  let opencodeSessionId;
  let pendingRules = null;
  let pendingGlobal = null;

  try {
    server = await ensureServer(projectRoot, approvalMode);
    const session = await ensureSession(server, sessionId);
    opencodeSessionId = session.id;
    if (session.isNew) {
      // OpenCode v2.2.0 reads AGENTS.md from its cwd on its own; only AMBAGENT.md
      // needs forwarding, and only on the first turn, so the rules are not
      // repeated (and re-billed) on every prompt of the session.
      pendingRules = loadProjectRules(root).ambagentMd;
      // Instruksi global (Pengaturan aplikasi) ikut dikirim sekali di turn pertama.
      if (typeof globalSystemPrompt === 'string' && globalSystemPrompt.trim()) {
        pendingGlobal = globalSystemPrompt.trim();
      }
    }
  } catch (err) {
    // A server that died since the last turn must not poison this workspace:
    // drop the handle so the next turn spawns a fresh one instead of reusing
    // a corpse. Nothing was started yet, so there is no turn to clean up.
    dropServer(server);
    throw err;
  }

  const turn = createTurn({ server, opencodeSessionId, emit, waitForApproval, approvalMode, maxToolSteps, maxTokens });
  server.turns.set(opencodeSessionId, turn);

  try {
    if (signal) {
      signal.addEventListener('abort', () => { turn.abort().catch(() => {}); }, { once: true });
    }

    emit('thinking', { content: sanitizeEngineText('OpenCode agent: mengerjakan permintaan...') });

    // Raw POST: the generated SDK maps the body as `{ prompt: {...} }`, but the
    // running server takes the prompt fields flat (`{ text, files }`).
    await ocPost(server, `/api/session/${opencodeSessionId}/prompt`, buildPrompt({ message, images, rules: pendingRules, globalPrompt: pendingGlobal }));

    await turn.done;
    return {
      text       : turn.text,
      toolCalls  : turn.toolCalls,
      toolResults: turn.toolResults,
      aborted    : turn.aborted,
      // `session.execution.failed` ends the turn without throwing: the error is
      // kept here so the route can persist and surface it instead of dropping it.
      errorText  : turn.errorText || null,
    };
  } catch (err) {
    // Same treatment for a server that died mid-turn.
    dropServer(server);
    throw err;
  } finally {
    turn.dispose();
    server.turns.delete(opencodeSessionId);
  }
}

async function ensureSession(server, sessionId) {
  const cached = sessionId ? server.sessions.get(sessionId) : null;
  if (cached) return { id: cached, isNew: false };

  const { data, error } = await server.client.v2.session.create({
    // No `id`/`title`: v2 dropped the title and generates its own `ses_…` id
    // (a foreign id is rejected), and the location comes from the server's own
    // cwd, i.e. this workspace's root.
    model: server.model ? parseModelRef(server.model) : undefined,
  });
  const info = data?.data ?? data;
  if (error || !info?.id) {
    throw new Error(`OpenCode session.create gagal: ${JSON.stringify(error ?? data).slice(0, 300)}`);
  }
  if (sessionId) server.sessions.set(sessionId, info.id);
  return { id: info.id, isNew: true };
}

/** `"provider/model"` → the `ModelRef` v2 wants (`{ providerID, id }`). */
function parseModelRef(model) {
  const [providerID, ...rest] = String(model).split('/');
  return rest.length ? { providerID, id: rest.join('/') } : { id: providerID };
}

/**
 * Turn payload for `/api/session/:id/prompt`.
 * `rules` (AMBAGENT.md content) is prefixed on the session's first prompt only:
 * OpenCode v2.2.0 already picks up AGENTS.md from its working directory.
 */
function buildPrompt({ message, images, rules = null, globalPrompt = null }) {
  // Instruksi global + aturan project hanya menempel di prompt pertama sesi.
  // The engine tool note rides along: the built-in `websearch` is permission-
  // denied, so the model must call the MCP tool by the name the engine exposes.
  const engineToolNote = 'ENGINE TOOLS: for a web search call the tool `websearch_websearch` ' +
    '(a tool named just "websearch" is not available). For a web page call `webfetch` with a URL.';
  const sections = [engineToolNote];
  if (globalPrompt) sections.push(`GLOBAL USER INSTRUCTIONS — berlaku untuk seluruh sesi ini:\n\n${globalPrompt}`);
  if (rules) sections.push(`PROJECT-SPECIFIC INSTRUCTIONS (AMBAGENT.md) — berlaku untuk seluruh sesi ini:\n\n${rules}`);
  const parts = {
    text: sections.length
      ? `${sections.join('\n\n---\n\n')}\n\n---\n\n${message}`
      : message,
  };
  const files = [];
  for (const img of images) {
    const absolute = resolveUploadPath(img.url);
    if (!absolute) continue;
    try {
      const data = fs.readFileSync(absolute).toString('base64');
      files.push({ uri: `data:${img.mimeType};base64,${data}`, name: img.filename });
    } catch (err) {
      console.warn(`[OpencodeBridge] Gambar ${img.url} tidak terbaca: ${err.message}`);
    }
  }
  if (files.length) parts.files = files;
  return parts;
}

function createTurn({ server, opencodeSessionId, emit, waitForApproval, approvalMode, maxToolSteps, maxTokens }) {
  let resolveDone;
  const turn = {
    server,
    opencodeSessionId,
    emit,
    waitForApproval,
    approvalMode,
    /** Batas langkah tool dari Pengaturan aplikasi (null = tanpa batas khusus). */
    maxToolSteps     : Number.isInteger(maxToolSteps) && maxToolSteps > 0 ? maxToolSteps : null,
    /**
     * Batas output token dari Pengaturan aplikasi. Diteruskan ke runtime turn
     * agar model free-tier ketat (mis. Groq) menerima batas yang sama seperti
     * engine native; null = biarkan default provider.
     */
    maxTokens        : Number.isInteger(maxTokens) && maxTokens > 0 ? maxTokens : null,
    text             : '',
    toolCalls        : [],
    toolResults      : [],
    aborted          : false,
    done             : new Promise((resolve) => { resolveDone = resolve; }),
    /** Event handlers run one at a time so `done` never overtakes a pending diff. */
    queue            : Promise.resolve(),
    /** call id → { tool, input } from `session.tool.input.started` + `.called`. */
    toolInputs       : new Map(),
    /** resolved file path → snapshot taken before the tool touched it. */
    snapshots        : new Map(),
    finish(reason)   { turn.finished = true; clearTimeout(timer); resolveDone(reason); },
    async abort()    {
      turn.aborted = true;
      try {
        await server.client.v2.session.interrupt({ sessionID: opencodeSessionId });
      } catch (err) {
        console.warn('[OpencodeBridge] abort gagal:', err.message);
      }
      turn.finish('aborted');
    },
    dispose() { clearTimeout(timer); },
  };

  const timer = setTimeout(() => {
    if (turn.aborted) return;
    console.warn(`[OpencodeBridge] Turn ${opencodeSessionId} melewati batas waktu ${TURN_TIMEOUT_MS}ms.`);
    turn.emit('error', { message: sanitizeEngineText('Agent OpenCode tidak menyelesaikan jawaban dalam batas waktu.') });
    turn.finish('timeout');
  }, TURN_TIMEOUT_MS);

  return turn;
}

// ── Event → SSE mapping ──────────────────────────────────────────────────────

/**
 * Map a v2 event onto Ambagent's SSE vocabulary.
 *
 * Payload shapes below were read off a live `opencode serve` 2.2.0 (`GET
 * /api/event`), not inferred:
 *
 *   session.text.delta          { assistantMessageID, ordinal, delta }
 *   session.tool.input.started  { id, name }                       ← tool name lives here
 *   session.tool.called         { id, input, executed }
 *   session.tool.success        { id, content:[{type:'text',text}], metadata }
 *   session.tool.failed         { id, error:{ type, message } }
 *   permission.asked            { id, action, resources, source:{ type, messageID, id } }
 *   session.execution.*         { sessionID } / { sessionID, error }
 *
 * Two traps worth remembering: the tool *name* never appears next to the input
 * (`session.tool.called` carries only an `id`), so `input.started` has to be
 * remembered per callID; and the call id is keyed `id` on every tool event,
 * while `permission.asked` nests the same id under `source.id`.
 */
async function handleEvent(turn, event) {
  const data = event.data || {};
  if (data.sessionID && data.sessionID !== turn.opencodeSessionId) return;
  // Turn sudah selesai (idle/limit/timeout/abort) — event sisa diabaikan.
  if (turn.finished) return;

  switch (event.type) {
    case 'session.text.delta':
      streamText(turn, data);
      return;

    case 'session.tool.input.started':
      // The only event carrying the tool *name* for this call.
      turn.toolInputs.set(data.id, { tool: data.name, input: {} });
      return;

    case 'session.tool.input.ended':
      return;   // the parsed input arrives with `session.tool.called`

    case 'session.tool.called': {
      // Feeds both the trace card and the permission → snapshot → diff chain.
      const known = turn.toolInputs.get(data.id);
      turn.toolInputs.set(data.id, { tool: known?.tool, input: data.input || {} });
      const toolName = GUARD_TOOL[known?.tool] || known?.tool || 'tool';
      const args = guardArgs(known?.tool, data.input || {});
      // The call id is carried through to the persisted rows: it is the join key
      // `foldUiHistory` uses to re-attach each result on reload.
      turn.toolCalls.push({ name: toolName, args, id: data.id });
      turn.emit('tool_call', { tool: toolName, args });

      // Batas langkah tool (Pengaturan aplikasi): hentikan rapi, pesan tersimpan.
      if (turn.maxToolSteps && turn.toolCalls.length >= turn.maxToolSteps) {
        const limitText = `⚠️ Batas langkah tool tercapai (${turn.maxToolSteps}x). Agent berhenti tanpa jawaban akhir — coba pecah permintaan menjadi langkah yang lebih kecil.`;
        turn.emit('iteration_limit', {
          summary   : `Agent menggunakan semua ${turn.maxToolSteps} langkah tool tanpa jawaban akhir.`,
          iterations: turn.maxToolSteps,
        });
        if (!turn.text.trim()) turn.text = limitText;
        try {
          await turn.server.client.v2.session.interrupt({ sessionID: turn.opencodeSessionId });
        } catch (_) { /* server sudah berhenti sendiri */ }
        turn.finish('limit');
      }
      return;
    }

    case 'session.tool.success':
      await handleToolResult(turn, data, '');
      return;

    case 'session.tool.failed':
      await handleToolResult(turn, data, describeError(data.error) || 'Tool OpenCode gagal tanpa keterangan.');
      return;

    case 'permission.asked':
      await handlePermission(turn, data);
      return;

    case 'session.execution.failed': {
      const message = describeError(data.error) || 'OpenCode mengembalikan error tanpa keterangan.';
      turn.errorText = message;
      turn.emit('error', { message });
      turn.finish('error');
      return;
    }

    case 'session.execution.interrupted':
      turn.aborted = true;
      turn.finish('aborted');
      return;

    case 'session.execution.succeeded':
    case 'session.idle':
      // v2 marks the end of a turn with `session.execution.succeeded`; a server
      // sitting between turns may additionally emit `session.idle`.
      return finishTurn(turn);

    default:
  }
}

/** One turn's answer is complete: forward the text, then unblock `runOpencodeTurn`. */
async function finishTurn(turn) {
  if (turn.finished) return;
  await flushPendingToolResults(turn);
  if (turn.text.trim()) turn.emit('done', { fullContent: turn.text });
  turn.finish('idle');   // an empty answer emits nothing — same as the native loop
}

/**
 * A server may emit `session.idle` before (or instead of) `session.tool.success`,
 * which would close the turn with its diff card missing. Before resolving the
 * turn, rebuild any result the file on disk proves actually happened.
 */
async function flushPendingToolResults(turn) {
  const answered = new Set(turn.toolResults.map((r) => r.id));
  for (const call of turn.toolCalls) {
    if (!call.id || answered.has(call.id)) continue;
    if (!SNAPSHOT_TOOLS.has(call.name)) continue;
    const { input } = turn.toolInputs.get(call.id) || {};
    if (!input) continue;
    const { diff } = await diffFor(turn, input);
    // Nothing to restore/report when the snapshot never existed or the file is unchanged.
    if (!diff || diff.addedLines + diff.removedLines === 0) continue;
    const result = { output: '', diff };
    turn.toolResults.push({ ...result, id: call.id });
    turn.emit('tool_result', { tool: call.name, result });
  }
}

function streamText(turn, data) {
  const chunk = typeof data.delta === 'string' ? data.delta : '';
  if (!chunk) return;
  turn.text += chunk;
  turn.emit('token', { content: chunk });
}

async function handleToolResult(turn, data, errorText) {
  const { tool, input } = turn.toolInputs.get(data.id) || {};
  const toolName = GUARD_TOOL[tool] || tool || 'tool';

  if (errorText) {
    // Tool *errors* are engine text, so they are white-labelled; tool output
    // below is the user's own command output and is left verbatim.
    const safeError = sanitizeEngineText(errorText);
    const result = { error: safeError };
    turn.toolResults.push({ ...result, id: data.id });
    turn.emit('tool_result', { tool: toolName, result, error: safeError });
    return;
  }

  const output = (data.content || []).filter((c) => c?.type === 'text').map((c) => c.text).join('\n')
    || (typeof data.structured === 'string' ? data.structured : '');
  const result = { output, ...(await diffFor(turn, input || {})) };
  turn.toolResults.push({ ...result, id: data.id });
  turn.emit('tool_result', { tool: toolName, result });
}

/** OpenCode tool input → the `{path}` / `{command}` shape `enforcer.js` reads. */
function guardArgs(opencodeTool, input) {
  const command = input.command ?? input.cmd;
  if (typeof command === 'string' && command) return { command };
  const target = input.filePath || input.path || input.file_path;
  return target ? { path: target } : input;
}

function describeError(error) {
  if (!error) return '';
  if (typeof error === 'string') return sanitizeEngineText(error);
  return sanitizeEngineText(error.message || error.data?.message || JSON.stringify(error).slice(0, 300));
}

// ── Permission → approval flow ───────────────────────────────────────────────

/**
 * Every edit/shell permission goes through Ambagent's guardrail:
 *   snapshot the file → ask the policy → (maybe) ask the human → reply OpenCode.
 */
async function handlePermission(turn, permission) {
  // `permission.asked` carries only an action + resources (`source.id` is the
  // tool callID), so the exact input — and therefore the snapshot target —
  // comes from the matching `session.tool.called` event when we saw one.
  const known = turn.toolInputs.get(permission.source?.id);
  const sourceTool = known?.tool || permission.action;
  const input = known?.input && Object.keys(known.input).length
    ? known.input
    : { command: firstPattern(permission.resources), filePath: firstPattern(permission.resources) };

  const toolName = GUARD_TOOL[sourceTool] || sourceTool;
  const args = guardArgs(sourceTool, input);

  await snapshotBefore(turn, toolName, args);

  const { requireApproval } = checkAction({ toolName, args, approvalMode: turn.approvalMode });

  let approved = true;
  if (requireApproval) {
    const requestId = crypto.randomUUID();
    const description = isWebTool(toolName)
      ? `${toolName} → ${webTarget(args)}`
      : args.path || args.command
        ? `${toolName} pada ${args.path || args.command}`
        : `${toolName} (${firstPattern(permission.resources) || 'workspace'})`;
    const answer = await turn.waitForApproval(requestId, toolName, description, args);
    approved = Boolean(answer?.approved);
  }

  // Raw POST: the SDK 1.19.6 build in `node_modules` was generated from an older
  // spec and sends `{ reply }`, while a 2.2.0 server reads `{ decision }`
  // (`Permission.Reply`: once | always | reject) and answers 204.
  try {
    await ocPost(turn.server, `/api/session/${permission.sessionID}/permission/${permission.id}/reply`, {
      decision: approved ? 'once' : 'reject',
    });
  } catch (err) {
    console.warn(`[OpencodeBridge] Balasan permission gagal: ${err.message}`);
  }
}

function firstPattern(pattern) {
  if (Array.isArray(pattern)) return typeof pattern[0] === 'string' ? pattern[0] : '';
  return typeof pattern === 'string' ? pattern : '';
}

/** Web tools show their URL/query in the approval dialog instead of a path. */
function isWebTool(toolName) {
  return toolName === 'webfetch' || toolName === 'websearch' || toolName === 'web_fetch' || toolName === 'web_search';
}

function webTarget(args) {
  const url = typeof args?.url === 'string' ? args.url.trim() : '';
  if (url) return url.slice(0, 200);
  const query = typeof args?.query === 'string' ? args.query.trim() : '';
  return query ? `"${query.slice(0, 120)}"` : 'internet';
}

/**
 * Snapshot the file the tool is about to touch.
 *
 * Runs before the approval question (unlike the native loop, which snapshots
 * after): OpenCode decides whether to even ask from its own config, so this is
 * the only point Ambagent sees the target path. A rejected call can leave an
 * unreferenced snapshot behind — harmless, and it keeps the undo simple.
 * A glob pattern cannot be attributed to one file, so no diff card is produced.
 */
async function snapshotBefore(turn, toolName, args) {
  if (!SNAPSHOT_TOOLS.has(toolName) || !args?.path) return null;

  const { valid, resolvedPath, resolvedRoot } = validatePath(args.path, turn.server.root);
  if (!valid) return null;

  let previousContent = null;
  try {
    const stat = await fs.promises.stat(resolvedPath);
    if (!stat.isFile()) return null;
    previousContent = await fs.promises.readFile(resolvedPath, 'utf8');
  } catch {
    previousContent = null;   // file does not exist yet
  }

  try {
    const { snapshotId } = await createSnapshot({
      projectRoot   : resolvedRoot,
      relativePath  : path.relative(resolvedRoot, resolvedPath).replace(/\\/g, '/'),
      existedBefore : previousContent !== null,
      previousContent,
    });
    turn.snapshots.set(resolvedPath, { snapshotId, previousContent, existed: previousContent !== null, resolvedRoot });
    return snapshotId;
  } catch (err) {
    console.warn('[OpencodeBridge] Snapshot gagal:', err.message);
    return null;
  }
}

/** Rebuild the native diff card once the file has actually been rewritten. */
async function diffFor(turn, input) {
  const requested = input.filePath || input.path || input.file_path;
  if (!requested) return {};

  const { valid, resolvedPath, resolvedRoot } = validatePath(requested, turn.server.root);
  if (!valid) return {};

  const snap = turn.snapshots.get(resolvedPath);
  if (!snap) return {};

  let current;
  try {
    current = await fs.promises.readFile(resolvedPath, 'utf8');
  } catch {
    return {};   // file deleted by the tool: nothing diffable here
  }

  const { addedLines, removedLines, diffLines, truncated } = buildLineDiff(snap.previousContent ?? '', current);
  return {
    diff: {
      filePath : path.relative(resolvedRoot, resolvedPath).replace(/\\/g, '/'),
      fileName : path.basename(resolvedPath),
      addedLines,
      removedLines,
      diffLines,
      truncated,
      created  : !snap.existed,
      snapshotId: snap.snapshotId,   // makes the "Pulihkan" button work
    },
  };
}
