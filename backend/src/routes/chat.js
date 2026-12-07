import express from 'express';
import { runAgentLoop } from '../agent/agentLoop.js';
import { isOpencodeAvailable, runOpencodeTurn } from '../agent/opencodeBridge.js';
import { sanitizeEngineText } from '../utils/engineText.js';
import { defaultProjectRoot, resolveExistingDirectory } from '../config/projectRoot.js';
import { getActiveConfig } from '../config/llmConfig.js';
import { getAppSettings } from '../config/appSettings.js';
import { sanitizeImages } from '../config/uploads.js';
import { resolveApprovalMode } from '../guardrails/enforcer.js';
import { createTurnRecorder } from '../utils/turnTimeline.js';
import {
  createSession,
  getSession,
  listSessions,
  searchSessions,
  updateSessionTitle,
  updateSessionTitleIfDefault,
  updateSessionPinned,
  deleteSession,
  deleteAllSessions,
  saveRawMessage,
  getHistory,
  getUiHistory,
  deleteMessagesFrom,
} from '../db/queries.js';

export const chatRouter = express.Router();

// ── Approval store ────────────────────────────────────────────────────────────
const approvalStore = new Map();

// ── Session routes ────────────────────────────────────────────────────────────

/** GET /api/sessions — list all sessions; `?q=` searches titles + message text */
chatRouter.get('/sessions', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const sessions = q ? await searchSessions(q) : await listSessions();
    res.json(sessions);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/sessions — create a new session */
chatRouter.post('/sessions', async (req, res) => {
  try {
    const title = req.body?.title || 'New Chat';
    const session = await createSession(title);
    res.status(201).json(session);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** PATCH /api/sessions/:id — rename and/or pin a session */
chatRouter.patch('/sessions/:id', async (req, res) => {
  try {
    const { title, is_pinned: isPinned } = req.body || {};

    if (title === undefined && isPinned === undefined) {
      return res.status(400).json({ error: 'title or is_pinned is required.' });
    }
    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim()) {
        return res.status(400).json({ error: 'title must be a non-empty string.' });
      }
      await updateSessionTitle(req.params.id, title.trim());
    }
    if (isPinned !== undefined) {
      if (typeof isPinned !== 'boolean') {
        return res.status(400).json({ error: 'is_pinned must be a boolean.' });
      }
      await updateSessionPinned(req.params.id, isPinned);
    }

    const session = await getSession(req.params.id);
    if (!session) return res.status(404).json({ error: 'Session not found.' });
    res.json({
      id: session.id,
      title: session.title,
      project_path: session.project_path,
      is_pinned: Boolean(session.is_pinned),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** DELETE /api/sessions — wipe ALL sessions & messages (requires { confirm: true }) */
chatRouter.delete('/sessions', async (req, res) => {
  if (req.body?.confirm !== true) {
    return res.status(400).json({ error: 'Konfirmasi diperlukan: kirim { "confirm": true } untuk menghapus seluruh riwayat.' });
  }
  try {
    const deletedCount = await deleteAllSessions();
    res.json({ ok: true, deletedCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** DELETE /api/sessions/:id — delete a session and its messages */
chatRouter.delete('/sessions/:id', async (req, res) => {
  try {
    await deleteSession(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/sessions/:id/messages — message history shaped for the UI */
chatRouter.get('/sessions/:id/messages', async (req, res) => {
  try {
    const history = await getUiHistory(req.params.id);
    res.json(history);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/sessions/:id/messages/from/:messageId — truncate for Retry / Edit.
 * Drops that row and everything after it, so the resent turn replaces the old
 * one instead of stacking a duplicate next to it (also gone after F5).
 */
chatRouter.delete('/sessions/:id/messages/from/:messageId', async (req, res) => {
  const messageId = Number.parseInt(req.params.messageId, 10);
  if (!Number.isInteger(messageId) || messageId <= 0) {
    return res.status(400).json({ error: 'messageId must be a positive integer.' });
  }
  try {
    const result = await deleteMessagesFrom(req.params.id, messageId);
    if (!result.ok) return res.status(404).json({ error: 'Message not found in this session.' });
    res.json({ ok: true, deleted: result.deleted });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Chat (SSE) ────────────────────────────────────────────────────────────────

/**
 * POST /api/chat
 * Body: { sessionId?: string, message: string }
 *
 * If sessionId is omitted a new session is created automatically.
 * Streams SSE events; saves user message and final assistant answer to DB.
 */
chatRouter.post('/chat', async (req, res) => {
  const { message } = req.body;
  const appSettings = getAppSettings();
  // Tanpa approvalMode eksplisit dari client → default dari Pengaturan aplikasi.
  const approvalMode = resolveApprovalMode(req.body?.approvalMode ?? appSettings.defaultApprovalMode);
  let { sessionId } = req.body;

  // ── Images (metadata only — files live in backend/uploads) ────────────────
  const imageCheck = sanitizeImages(req.body?.images);
  if (!imageCheck.ok) {
    return res.status(400).json({ error: imageCheck.error });
  }
  const images = imageCheck.images;

  const text = typeof message === 'string' ? message.trim() : '';
  if (!text && images.length === 0) {
    return res.status(400).json({ error: 'message is required and must be a non-empty string.' });
  }
  // A screenshot with no caption still needs a text part for most providers.
  const userText = text || 'Tolong analisis gambar ini.';

  // ── SSE headers ───────────────────────────────────────────────────────────
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  // Track all requestIds created for this SSE connection so we can clean up
  // if the client disconnects before approving/rejecting.
  const ownedRequestIds = new Set();

  const emit = (eventType, data) => {
    if (res.writableEnded) return;
    res.write(`event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  // The stream is the only place a turn's thought blocks and their timings
  // exist, so every event that reaches the browser is also folded into a
  // timeline payload. It is stored on the answer row (`messages.meta`) and
  // replayed by `getUiHistory`, which is what keeps the reloaded vertical
  // timeline — rail, dots, "Thought for Xs", timestamp — identical to live.
  const timeline = createTurnRecorder();
  const emitTurn = (eventType, data) => {
    emit(eventType, data);
    timeline.observe(eventType, data);
  };

  // Aborted when the client goes away (Stop button closes the SSE stream).
  // runAgentLoop and llmClient use it to cancel the in-flight provider request.
  const abortController = new AbortController();

  // Clean up any pending approvals owned by this connection when it closes.
  res.on('close', () => {
    abortController.abort();
    for (const id of ownedRequestIds) {
      if (approvalStore.has(id)) {
        console.warn(`[Approval] Client disconnected — auto-rejecting requestId=${id}`);
        approvalStore.get(id).resolve({ approved: false });
        approvalStore.delete(id);
      }
    }
    ownedRequestIds.clear();
  });

  const waitForApproval = (requestId, action, description, args) => {
    return new Promise((resolve) => {
      ownedRequestIds.add(requestId);
      approvalStore.set(requestId, { resolve });
      emit('approval_required', { action, description, args, requestId });

      // Safety timeout: auto-reject after 5 minutes to prevent hanging sessions.
      const timer = setTimeout(() => {
        if (approvalStore.has(requestId)) {
          console.warn(`[Approval] Timeout for requestId=${requestId}. Auto-rejecting.`);
          approvalStore.get(requestId).resolve({ approved: false });
          approvalStore.delete(requestId);
          ownedRequestIds.delete(requestId);
        }
      }, 5 * 60 * 1000);

      // Wrap resolve so the timer and ownedRequestIds are always cleaned up.
      approvalStore.set(requestId, {
        resolve: (result) => {
          clearTimeout(timer);
          ownedRequestIds.delete(requestId);
          resolve(result);
        },
      });
    });
  };

  // ── Resolve / create session ──────────────────────────────────────────────
  let sessionRecord = null;
  try {
    if (!sessionId) {
      // A workspace chosen while the chat was still a draft arrives with the
      // first message — apply it to the session we are about to create.
      const requestedPath = typeof req.body?.projectPath === 'string' ? req.body.projectPath.trim() : '';
      let initialPath = defaultProjectRoot();
      if (requestedPath) {
        const check = resolveExistingDirectory(requestedPath);
        if (check.valid) {
          initialPath = check.resolved;
        } else {
          console.warn(`[Chat] Ignoring draft workspace (${check.error}) — using ${initialPath}`);
        }
      }
      const session = await createSession('New Chat', initialPath);
      sessionId = session.id;
      sessionRecord = session;
      emit('session_created', { sessionId, projectPath: initialPath });
    } else {
      const existing = await getSession(sessionId);
      if (!existing) {
        const session = await createSession();
        sessionId = session.id;
        sessionRecord = session;
        emit('session_created', { sessionId });
      } else {
        sessionRecord = existing;
      }
    }
  } catch (err) {
    console.error('[Chat] DB error resolving session:', err);
    // Continue without DB if it's not available.
  }

  // ── Auto-title: first message renames a still-untitled session ────────────
  if (sessionRecord && (sessionRecord.title === 'New Chat' || !sessionRecord.title)) {
    const autoTitle = userText.replace(/\s+/g, ' ').trim().slice(0, 45);
    if (autoTitle) {
      try {
        const renamed = await updateSessionTitleIfDefault(sessionId, autoTitle);
        if (renamed) emit('session_renamed', { sessionId, title: autoTitle });
      } catch (err) {
        console.warn('[Chat] Auto-title failed:', err.message);
      }
    }
  }

  // ── Persist user message (raw format, images as metadata only) ────────────
  // The client-generated bubble id comes back with the row id, so a later Retry
  // or Edit can truncate from exactly this message.
  const clientMessageId = typeof req.body?.clientMessageId === 'string' ? req.body.clientMessageId : null;

  try {
    const userMessageId = await saveRawMessage(sessionId, {
      role: 'user',
      content: userText,
      ...(images.length > 0 ? { images } : {}),
    });
    if (userMessageId) {
      emit('message_saved', { role: 'user', messageId: userMessageId, clientMessageId });
    }
  } catch (err) {
    console.warn('[Chat] Could not save user message to DB:', err.message);
  }

  // ── Load conversation history ─────────────────────────────────────────────
  let history = [];
  try {
    history = await getHistory(sessionId);
    // Remove the last user message we just saved — agentLoop adds it via `message`.
    if (history.length > 0 && history[history.length - 1].role === 'user') {
      history = history.slice(0, -1);
    }
  } catch (err) {
    console.warn('[Chat] Could not load history from DB:', err.message);
  }

  // ── Project root: the session's own workspace, not a global env value ────
  let projectRoot = defaultProjectRoot();
  const sessionProjectPath = sessionRecord?.project_path;
  if (sessionProjectPath) {
    const check = resolveExistingDirectory(sessionProjectPath);
    if (check.valid) {
      projectRoot = check.resolved;
    } else {
      console.warn(`[Chat] Session workspace unusable (${check.error}) — falling back to ${projectRoot}`);
      emit('workspace_warning', {
        message: `Folder workspace sesi ini tidak dapat diakses (${check.error}). Menggunakan folder default: ${projectRoot}`,
        projectPath: projectRoot,
      });
    }
  }

  // ── Run agent loop ────────────────────────────────────────────────────────
  const { providerId: llmProvider, model: llmModel } = getActiveConfig();

  const runNativeLoop = () => runAgentLoop({
    message: userText,
    images,
    projectRoot,
    emit: emitTurn,
    waitForApproval,
    history,
    sessionId, // agent loop persists all intermediate messages itself
    provider: llmProvider,
    model   : llmModel,
    signal  : abortController.signal,
    approvalMode,
    maxToolSteps: appSettings.maxToolSteps,
    maxTokens: appSettings.maxTokens,
    globalSystemPrompt: appSettings.globalSystemPrompt,
    timeline, // persisting the turn's timeline rides on the answer row
  });

  // ── Engine: sesuai engineMode aplikasi (auto = OpenCode + fallback native) ─
  const explicitEngine = ['opencode', 'native'].includes(req.body?.engine) ? req.body.engine : null;
  const requestedEngine = explicitEngine
    ?? (appSettings.engineMode === 'native' ? 'native' : 'opencode');
  // 'opencode' wajib: tanpa fallback diam-diam ke native.
  const allowFallback = !explicitEngine && appSettings.engineMode === 'auto';

  let engine = requestedEngine;
  if (engine === 'opencode' && allowFallback) {
    const readiness = await isOpencodeAvailable(projectRoot);
    if (!readiness.available) {
      console.warn(`[Chat] Engine OpenCode tidak siap (${readiness.reason}) — memakai agent loop native.`);
      engine = 'native';
    }
  }

  try {
    if (engine === 'opencode') {
      // Nothing has reached the browser until a token or a tool card is emitted,
      // so a turn that dies before that (server gone, prompt rejected) can still
      // be replayed by the native loop without the user seeing two answers.
      let produced = false;
      const trackedEmit = (type, payload) => {
        if (type === 'token' || type === 'tool_call' || type === 'tool_result') produced = true;
        emitTurn(type, payload);
      };

      try {
        const out = await runOpencodeTurn({
          message: userText,
          images,
          projectRoot,
          emit: trackedEmit,
          waitForApproval,
          sessionId,
          signal: abortController.signal,
          approvalMode,
          maxToolSteps: appSettings.maxToolSteps,
          maxTokens: appSettings.maxTokens,
          globalSystemPrompt: appSettings.globalSystemPrompt,
        });
        if (out.errorText) {
          // The turn ended on `session.execution.failed`: keep the failure instead
          // of saving an empty answer, so it survives a reload.
          await persistOpencodeError(sessionId, out.errorText, emit, timeline.meta());
        } else {
          await persistOpencodeTurn(sessionId, out, emit, timeline.meta());
        }
      } catch (err) {
        // An explicitly requested engine keeps its error visible; so does
        // engineMode 'opencode' (no silent fallback).
        if (!allowFallback || produced || abortController.signal.aborted) throw err;
        console.warn(`[Chat] Engine OpenCode gagal (${err.message}) — beralih ke agent loop native.`);
        // Nothing of the failed attempt reached the browser: drop its steps so
        // the native turn's timeline starts clean.
        timeline.reset();
        await runNativeLoop();
      }
    } else {
      await runNativeLoop();
    }
  } catch (err) {
    // A client-side stop is expected, not an error worth surfacing.
    if (abortController.signal.aborted) {
      console.log('[Chat] Stream aborted by client.');
      if (!res.writableEnded) res.end();
      return;
    }
    console.error('[Chat] Agent loop error:', err);
    const errorText = sanitizeEngineText(err.message || 'An unexpected error occurred.');
    // Persist so the error survives Ctrl+R instead of leaving the turn
    // unanswered. `meta.isError` marks the row UI-only (getHistory drops it) and
    // the recorded timeline keeps the `Thought for Xs` block that streamed
    // before the failure, plus the Retry affordance the bubble draws.
    try {
      const errorId = await saveRawMessage(
        sessionId,
        { role: 'assistant', content: errorText },
        { isError: true, timeline: timeline.meta()?.timeline || [] },
      );
      if (errorId) emit('message_saved', { role: 'assistant', messageId: errorId });
    } catch (dbErr) {
      console.warn('[Chat] Could not save error message to DB:', dbErr.message);
    }
    emit('error', { message: errorText });
  }

  if (!res.writableEnded) res.end();
});

// ── OpenCode engine persistence ───────────────────────────────────────────────

/**
 * Persist an OpenCode turn in the same raw shape the native loop writes, so a
 * reload rebuilds the tool trace and the diff cards identically:
 * one `tool` row per result (its `diff` is picked up by `getUiHistory`) plus the
 * assistant answer carrying the tool calls. Call ids ride along so the rows can
 * be paired again on reload. `meta` is the turn's recorded timeline
 * (`utils/turnTimeline.js`): it makes the reloaded trace identical to live.
 */
async function persistOpencodeTurn(sessionId, out, emit, meta = null) {
  try {
    for (const result of out.toolResults) {
      await saveRawMessage(sessionId, {
        role: 'tool',
        ...(result.id ? { tool_call_id: result.id } : {}),
        content: JSON.stringify(result),
      });
    }
    if (out.text?.trim()) {
      const assistantId = await saveRawMessage(sessionId, {
        role: 'assistant',
        content: out.text,
        ...(out.toolCalls.length > 0
          ? {
              tool_calls: out.toolCalls.map((call) => ({
                type: 'function',
                ...(call.id ? { id: call.id } : {}),
                function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) },
              })),
            }
          : {}),
      }, meta);
      // Real DB id for the bubble, so Retry / Edit can address this turn.
      if (assistantId) emit?.('message_saved', { role: 'assistant', messageId: assistantId });
    }
  } catch (err) {
    // Persistence is best-effort — a DB outage must not fail a finished answer.
    console.warn('[Chat] Could not persist OpenCode turn:', err.message);
  }
}

/**
 * Persist a failed OpenCode turn. `meta.isError` marks the row UI-only (raw
 * history drops it) and the bubble keeps the recorded timeline, so the error the
 * user saw on screen is still there after Ctrl+R instead of an empty answer.
 */
async function persistOpencodeError(sessionId, errorText, emit, meta = null) {
  try {
    const errorId = await saveRawMessage(
      sessionId,
      { role: 'assistant', content: errorText },
      { isError: true, timeline: meta?.timeline || [] },
    );
    if (errorId) emit?.('message_saved', { role: 'assistant', messageId: errorId });
  } catch (err) {
    console.warn('[Chat] Could not persist OpenCode error:', err.message);
  }
}

// ── Approval ──────────────────────────────────────────────────────────────────

/**
 * POST /api/approval
 * Body: { requestId: string, approved: boolean }
 */
chatRouter.post('/approval', (req, res) => {
  const { requestId, approved } = req.body;

  if (!requestId || typeof requestId !== 'string') {
    return res.status(400).json({ error: 'requestId is required.' });
  }
  if (typeof approved !== 'boolean') {
    return res.status(400).json({ error: 'approved must be a boolean.' });
  }

  const pending = approvalStore.get(requestId);
  if (!pending) {
    return res.status(404).json({ error: `No pending approval for requestId="${requestId}".` });
  }

  pending.resolve({ approved });
  approvalStore.delete(requestId);

  console.log(`[Approval] requestId=${requestId} → approved=${approved}`);
  res.json({ ok: true, requestId, approved });
});
