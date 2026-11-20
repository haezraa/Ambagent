/**
 * scripts/lib/opencode-stub.mjs
 * -----------------------------
 * A stub OpenCode server speaking the v2 protocol the SDK client expects:
 * `GET /api/location`, `POST /api/session`, `POST /api/session/{id}/prompt`,
 * `GET /api/event` (SSE) and
 * `POST /api/session/{id}/permission/{requestID}/reply`.
 *
 * Events are the same `{ id, type, data }` frames a real v2 server emits.
 * Scripted turns are queued with `stub.scripts.push(fn)` before the request
 * that triggers them. Used by `selftest-opencode-bridge.mjs` (engine level) and
 * `selftest-chat-engine.mjs` (route level).
 */

import fs from 'node:fs';
import http from 'node:http';

export async function startStub({ sessionId = 'oc-session-1' } = {}) {
  const sseClients = [];
  const pendingPermissions = new Map();
  const scripts = [];
  const replies = [];
  let seq = 0;

  const frame = (type, data) => ({ id: `evt_${++seq}`, type, data: { timestamp: Date.now(), sessionID: sessionId, ...data } });

  const send = (event) => {
    if (process.env.BRIDGE_DEBUG) console.error(`[stub→] ${event.type}`);
    const chunk = `data: ${JSON.stringify(event)}\n\n`;
    for (const res of sseClients) res.write(chunk);
  };

  const waitForSseClient = async (timeoutMs = 3000) => {
    const deadline = Date.now() + timeoutMs;
    while (sseClients.length === 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    return sseClients.length > 0;
  };

  const waitForReply = (id, timeoutMs = 5000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no permission reply for ${id}`)), timeoutMs);
    pendingPermissions.set(id, (body) => { clearTimeout(timer); resolve(body.decision); });
  });

  // Payload shapes copied from a live `opencode serve` 2.2.0 event stream.
  const permission = (action, resource, id, callID) => frame('permission.asked', {
    id,
    action,
    resources: [resource],
    save: ['*'],
    source: { type: 'tool', messageID: 'msg-1', id: callID },
  });

  const textDelta = (text) => frame('session.text.delta', {
    assistantMessageID: 'msg-1', ordinal: 0, delta: text,
  });

  /** v2 announces the tool name here, one event before the input exists. */
  const toolStarted = (name, callID) => frame('session.tool.input.started', {
    assistantMessageID: 'msg-1', id: callID, name,
  });

  const toolCalled = (tool, callID, input) => [
    toolStarted(tool, callID),
    frame('session.tool.called', { assistantMessageID: 'msg-1', id: callID, input, executed: false }),
  ];

  const toolSuccess = (callID, output) => frame('session.tool.success', {
    assistantMessageID: 'msg-1', id: callID, content: [{ type: 'text', text: output }], metadata: { truncated: false }, executed: false,
  });

  const toolFailed = (callID, message) => frame('session.tool.failed', {
    assistantMessageID: 'msg-1', id: callID, error: { type: 'tool.execution', message }, executed: false,
  });

  /** v2 closes a turn with `session.execution.succeeded` (not `session.idle`). */
  const idle = () => frame('session.execution.succeeded', {});

  /** Edit flow: stream some text, ask permission, write on approval, report the tool. */
  const editScript = ({ file, original, edited }) => async (ctx) => {
    fs.writeFileSync(file, original, 'utf8');
    ctx.send(textDelta('Saya akan'));
    ctx.send(textDelta(' memperbaiki'));
    ctx.send(textDelta(' file itu.'));
    for (const ev of toolCalled('edit', 'call-edit', { filePath: file })) ctx.send(ev);
    ctx.send(permission('edit', file, 'perm-edit', 'call-edit'));
    if ((await ctx.waitForReply('perm-edit')) === 'once') {
      fs.writeFileSync(file, edited, 'utf8');
      ctx.send(toolSuccess('call-edit', 'edit applied'));
    }
    ctx.send(idle());
  };

  /** Shell flow: one destructive command straight into the guardrail. */
  const shellScript = (command = 'rm -rf build') => async (ctx) => {
    for (const ev of toolCalled('shell', 'call-shell', { command, workdir: process.cwd() })) ctx.send(ev);
    ctx.send(permission('shell', command, 'perm-shell', 'call-shell'));
    await ctx.waitForReply('perm-shell');
    ctx.send(idle());
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const json = (body, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const readBody = async () => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      return raw ? JSON.parse(raw) : {};
    };

    // Health probe.
    if (req.method === 'GET' && url.pathname === '/api/location') {
      const dir = process.env.STUB_LOCATION || process.cwd();
      return json({ directory: dir, project: { id: 'stub-project', directory: dir, canonical: dir } });
    }

    if (req.method === 'GET' && url.pathname === '/api/event') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify({ id: 'evt_0', type: 'server.connected', data: {} })}\n\n`);
      sseClients.push(res);
      req.on('close', () => {
        const i = sseClients.indexOf(res);
        if (i >= 0) sseClients.splice(i, 1);
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/session') {
      const body = await readBody();
      return json({ data: { id: body.id || sessionId, version: '2', time: { created: Date.now(), updated: Date.now() } } });
    }

    const promptMatch = url.pathname.match(/^\/api\/session\/([^/]+)\/prompt$/);
    if (req.method === 'POST' && promptMatch) {
      const body = await readBody();
      // `STUB_FAIL_PROMPT` simulates a server healthy enough to pass the probe
      // but unable to run a turn (used to check the native fallback).
      if (process.env.STUB_FAIL_PROMPT) return json({ _tag: 'InternalServerError', message: 'prompt rejected by stub' }, 500);
      const script = scripts.shift();
      json({ data: { sessionID: promptMatch[1], admitted: true } });
      if (!script) return;
      void (async () => {
        // The event pump subscribes right after the health probe — wait for it
        // so no scripted event is emitted into the void.
        if (!(await waitForSseClient())) throw new Error('no SSE client connected');
        await script({ sessionID: promptMatch[1], body, send, waitForReply, permission, textDelta, toolCalled, toolSuccess, toolFailed, idle });
      })().catch((err) => console.error('[stub] script failed:', err.message));
      return;
    }

    const permMatch = url.pathname.match(/^\/api\/session\/([^/]+)\/permission\/([^/]+)\/reply$/);
    if (req.method === 'POST' && permMatch) {
      const body = await readBody();
      replies.push({ permissionID: permMatch[2], decision: body.decision });
      const resolver = pendingPermissions.get(permMatch[2]);
      if (resolver) { pendingPermissions.delete(permMatch[2]); resolver(body); }
      res.writeHead(204);
      return res.end();
    }

    json({ error: 'not found' }, 404);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    sessionId,
    scripts,
    replies,
    editScript,
    shellScript,
    textDelta,
    toolCalled,
    toolSuccess,
    toolFailed,
    idle,
    async close() {
      for (const res of sseClients) res.end();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
