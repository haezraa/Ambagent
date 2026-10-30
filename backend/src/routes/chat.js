/**
 * src/routes/chat.js
 * ------------------
 * Express router that exposes two endpoints:
 *
 *   POST /api/chat      — Accepts { sessionId, message }, streams SSE events
 *                         produced by the agent loop back to the client.
 *
 *   POST /api/approval  — Accepts { requestId, approved: boolean }.
 *                         Resolves a pending Promise that the agent loop is
 *                         awaiting, unblocking the risky-action flow.
 */

import express from 'express';
import path from 'path';
import { runAgentLoop } from '../agent/agentLoop.js';

export const chatRouter = express.Router();

// ── Approval store ──────────────────────────────────────────────────────────
// Maps requestId → { resolve, reject } of a Promise created inside agentLoop.
// When POST /api/approval arrives it finds and resolves the correct Promise.
const approvalStore = new Map();

/**
 * POST /api/chat
 *
 * Body: { sessionId: string, message: string }
 *
 * Opens an SSE stream and runs the agent loop. Every event produced by the
 * loop is forwarded to the client in the format:
 *   event: <type>\ndata: <JSON>\n\n
 */
chatRouter.post('/chat', async (req, res) => {
  const { sessionId, message } = req.body;

  // Validate required fields.
  if (!message || typeof message !== 'string' || message.trim() === '') {
    return res.status(400).json({ error: 'message is required and must be a non-empty string.' });
  }

  // ── SSE Headers ──────────────────────────────────────────────────────────
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  // Tell nginx / other reverse-proxies not to buffer this response.
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders(); // Send headers immediately so the browser opens the stream.

  console.log(`[Chat] New request — session=${sessionId || 'anonymous'}, message="${message.slice(0, 80)}..."`);

  // ── Helper: send one SSE event ───────────────────────────────────────────
  /**
   * @param {string} eventType  - One of: thinking, tool_call, tool_result,
   *                              approval_required, token, done, error, iteration_limit
   * @param {object} data       - Payload; will be JSON-stringified.
   */
  const emit = (eventType, data) => {
    // Guard: only write if the connection is still open.
    if (res.writableEnded) return;
    res.write(`event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  // ── Helper: request human approval ──────────────────────────────────────
  /**
   * Creates a Promise whose resolver is stored in approvalStore so that
   * POST /api/approval can resolve it asynchronously.
   *
   * @param {string} requestId   - Unique ID for this approval request.
   * @param {string} action      - Short action label shown in the UI.
   * @param {string} description - Human-readable description of what will happen.
   * @returns {Promise<{ approved: boolean }>}
   */
  const waitForApproval = (requestId, action, description) => {
    return new Promise((resolve) => {
      // Store the resolver so /api/approval can call it.
      approvalStore.set(requestId, { resolve });

      // Emit the approval_required event to the frontend.
      emit('approval_required', { action, description, requestId });

      // Safety timeout: auto-reject after 5 minutes to prevent hanging sessions.
      setTimeout(() => {
        if (approvalStore.has(requestId)) {
          console.warn(`[Approval] Timeout for requestId=${requestId}. Auto-rejecting.`);
          approvalStore.get(requestId).resolve({ approved: false });
          approvalStore.delete(requestId);
        }
      }, 5 * 60 * 1000);
    });
  };

  // ── Resolve project root ─────────────────────────────────────────────────
  const rawRoot = process.env.PROJECT_ROOT || './dummy-project';
  // Resolve relative to the process working directory (backend root).
  const projectRoot = path.resolve(process.cwd(), rawRoot);

  // ── Run the agent loop ───────────────────────────────────────────────────
  try {
    await runAgentLoop({
      message: message.trim(),
      projectRoot,
      emit,
      waitForApproval,
    });
  } catch (err) {
    console.error('[Chat] Agent loop threw an unhandled error:', err);
    emit('error', { message: err.message || 'An unexpected error occurred in the agent loop.' });
  } finally {
    // Always close the SSE stream when we're done.
    if (!res.writableEnded) {
      res.end();
    }
  }
});

/**
 * POST /api/approval
 *
 * Body: { requestId: string, approved: boolean }
 *
 * Called by the frontend when the user clicks "Approve" or "Reject" on a
 * risky-action prompt. Resolves the matching Promise in approvalStore.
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
    // Could have already timed out or never existed.
    return res.status(404).json({ error: `No pending approval found for requestId="${requestId}".` });
  }

  // Resolve the awaiting Promise in the agent loop.
  pending.resolve({ approved });
  approvalStore.delete(requestId);

  console.log(`[Approval] requestId=${requestId} → approved=${approved}`);
  res.json({ ok: true, requestId, approved });
});
