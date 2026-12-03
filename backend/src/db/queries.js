import { getPool } from './connection.js';
import crypto from 'crypto';
import { defaultProjectRoot } from '../config/projectRoot.js';
import { compactToolResult } from '../utils/toolSummary.js';
import { stepsFromMeta } from '../utils/turnTimeline.js';

// ── Sessions ──────────────────────────────────────────────────────────────────

export async function createSession(title = 'New Chat', projectPath = defaultProjectRoot()) {
  const db = getPool();
  const id = crypto.randomUUID();
  await db.execute(
    'INSERT INTO sessions (id, title, project_path) VALUES (?, ?, ?)',
    [id, title, projectPath]
  );
  return { id, title, project_path: projectPath };
}

export async function getSession(sessionId) {
  const db = getPool();
  const [rows] = await db.execute('SELECT * FROM sessions WHERE id = ?', [sessionId]);
  return rows[0] || null;
}

export async function listSessions() {
  const db = getPool();
  const [rows] = await db.execute(
    `SELECT id, title, project_path, is_pinned, created_at, updated_at
       FROM sessions
      ORDER BY is_pinned DESC, updated_at DESC`
  );
  return rows.map((r) => ({ ...r, is_pinned: Boolean(r.is_pinned) }));
}

/**
 * Full-text-ish search over session titles and message contents.
 * Empty query returns the normal list so the sidebar has one code path.
 *
 * @param {string} query
 * @param {number} [limit]
 */
export async function searchSessions(query, limit = 30) {
  const q = String(query || '').trim();
  const db = getPool();

  if (!q) return listSessions();

  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

  const [rows] = await db.execute(
    `SELECT s.id, s.title, s.project_path, s.is_pinned, s.created_at, s.updated_at,
            (SELECT m.content
               FROM messages m
              WHERE m.session_id = s.id
                AND m.role = 'user'
                AND m.content LIKE ?
              ORDER BY m.id ASC
              LIMIT 1) AS snippet
       FROM sessions s
      WHERE s.title LIKE ?
         OR EXISTS (
              SELECT 1 FROM messages m2
               WHERE m2.session_id = s.id
                 AND m2.content LIKE ?
            )
      ORDER BY s.is_pinned DESC, s.updated_at DESC
      LIMIT ${Number.isInteger(limit) && limit > 0 ? limit : 30}`,
    [like, like, like]
  );

  return rows.map((r) => ({
    ...r,
    is_pinned: Boolean(r.is_pinned),
    snippet: typeof r.snippet === 'string' ? r.snippet.slice(0, 120) : null,
  }));
}

export async function updateSessionTitle(sessionId, title) {
  const db = getPool();
  await db.execute('UPDATE sessions SET title = ? WHERE id = ?', [title, sessionId]);
}

/**
 * Rename a session only while it still carries the placeholder title, so a
 * manual rename or an earlier auto-title is never overwritten.
 * @returns {Promise<boolean>} true when the title was updated.
 */
export async function updateSessionTitleIfDefault(sessionId, title) {
  const clean = String(title || '').trim();
  if (!clean) return false;
  const db = getPool();
  const [result] = await db.execute(
    'UPDATE sessions SET title = ? WHERE id = ? AND (title IS NULL OR title = ? OR title = ?)',
    [clean, sessionId, 'New Chat', '']
  );
  return result.affectedRows > 0;
}

/** Pin / unpin a session so it sorts above the regular history list. */
export async function updateSessionPinned(sessionId, isPinned) {
  const db = getPool();
  await db.execute('UPDATE sessions SET is_pinned = ? WHERE id = ?', [isPinned ? 1 : 0, sessionId]);
}

/** Set the per-session workspace (absolute folder path). */
export async function updateSessionWorkspace(sessionId, projectPath) {
  const db = getPool();
  await db.execute('UPDATE sessions SET project_path = ? WHERE id = ?', [projectPath, sessionId]);
}

export async function deleteSession(sessionId) {
  const db = getPool();
  await db.execute('DELETE FROM sessions WHERE id = ?', [sessionId]);
}

/** Hapus seluruh sesi; pesan ikut terhapus lewat ON DELETE CASCADE. */
export async function deleteAllSessions() {
  const db = getPool();
  const [result] = await db.execute('DELETE FROM sessions');
  return result.affectedRows ?? 0;
}

// ── Messages ──────────────────────────────────────────────────────────────────

/**
 * Save a full OpenAI-format message object to the database.
 * The raw_message column stores the complete object (including tool_calls,
 * tool_call_id, name, etc.) so it can be reconstructed perfectly.
 *
 * @param {string} sessionId
 * @param {object} msgObject - Full OpenAI message: { role, content, tool_calls?, tool_call_id?, name? }
 * @param {object|null} [meta] - Turn timeline payload (`turnTimeline.meta()`); null for raw rows.
 */
export async function saveRawMessage(sessionId, msgObject, meta = null) {
  const db = getPool();
  const content = typeof msgObject.content === 'string'
    ? msgObject.content
    : msgObject.content != null ? JSON.stringify(msgObject.content) : null;

  const [result] = await db.execute(
    'INSERT INTO messages (session_id, role, content, raw_message, meta) VALUES (?, ?, ?, ?, ?)',
    [sessionId, msgObject.role, content, JSON.stringify(msgObject), meta ? JSON.stringify(meta) : null]
  );
  // The insert id lets the SSE layer hand the frontend a real DB id for a fresh
  // message, so Retry / Edit can truncate from it without reloading history.
  return result?.insertId ?? null;
}

/**
 * Delete one message and every message after it in the same session — the DB
 * side of Retry / Edit. Ownership is checked first: a messageId from another
 * session would otherwise wipe an unrelated `id >= ?` range.
 *
 * @param {string} sessionId
 * @param {number} messageId
 * @returns {Promise<{ok: boolean, deleted: number, reason?: string}>}
 */
export async function deleteMessagesFrom(sessionId, messageId, db = getPool()) {
  const [rows] = await db.execute(
    'SELECT id FROM messages WHERE id = ? AND session_id = ? LIMIT 1',
    [messageId, sessionId]
  );
  if (!rows.length) return { ok: false, deleted: 0, reason: 'message_not_in_session' };

  const [result] = await db.execute(
    'DELETE FROM messages WHERE session_id = ? AND id >= ?',
    [sessionId, messageId]
  );
  return { ok: true, deleted: result?.affectedRows ?? 0 };
}

/**
 * Drop the UI-only error rows before the history is replayed to the model.
 *
 * A failed turn is stored so its red bubble survives Ctrl+R (`meta.isError`).
 * Feeding that row back to the provider would make the model treat a string it
 * never produced as its own previous answer. Older rows carried the flag on
 * `raw_message`, so both shapes are honoured. Pure, so it is checked without a DB.
 *
 * @param {Array<{raw_message, meta}>} rows
 */
export function filterErrorRows(rows) {
  return rows.filter((row) => {
    if (parseMeta(row.meta)?.isError) return false;
    try {
      const raw = typeof row.raw_message === 'string' ? JSON.parse(row.raw_message) : row.raw_message;
      return !raw?.isError;
    } catch {
      return true;
    }
  });
}

/**
 * Returns the full OpenAI-format conversation history reconstructed from raw_message.
 * Excludes system messages (they are rebuilt from scratch each request) and any
 * UI-only error row (see `filterErrorRows`).
 * Safe to pass directly to the LLM as the `history` array.
 */
export async function getHistory(sessionId) {
  const db = getPool();
  const [rows] = await db.execute(
    'SELECT raw_message, meta FROM messages WHERE session_id = ? AND role != ? ORDER BY id ASC',
    [sessionId, 'system']
  );

  return filterErrorRows(rows)
    .map((row) => {
      try {
        // mysql2 may already parse JSON columns — handle both cases
        return typeof row.raw_message === 'string'
          ? JSON.parse(row.raw_message)
          : row.raw_message;
      } catch {
        // Fallback: should never happen, but don't crash the agent loop
        return { role: 'user', content: '[corrupted message]' };
      }
    });
}

/**
 * UI-shaped history: one entry per bubble the user should actually see.
 *
 * The agent loop persists every intermediate step (assistant `tool_calls` with
 * null/empty content, plus each `tool` result). Rendering those verbatim gives
 * empty "Ambagent" bubbles after a reload, so they are folded into the next
 * assistant answer as `steps` metadata instead.
 *
 * @returns {Promise<Array<{id, role, content, images?, steps?, diffs?, isError?, created_at}>>}
 */
export async function getUiHistory(sessionId) {
  const db = getPool();
  const [rows] = await db.execute(
    'SELECT id, role, content, raw_message, meta, created_at FROM messages WHERE session_id = ? AND role != ? ORDER BY id ASC',
    [sessionId, 'system']
  );

  return foldUiHistory(rows);
}

/**
 * `messages.meta` comes back parsed from mysql2 on some versions and as a JSON
 * string on others; a malformed value must never break the history load.
 */
function parseMeta(value) {
  if (!value) return null;
  try {
    return typeof value === 'string' ? JSON.parse(value) : value;
  } catch {
    return null;
  }
}

/**
 * Attach this turn's stored diffs to the replayed tool steps that lack one.
 *
 * `meta` written before diffs were recorded (or a step whose diff was capped
 * away) still has the full diff sitting in the turn's `tool` row, so it is
 * borrowed here rather than dropped: without it the `Write` / `Edit` row loses
 * both its `4 lines` / `Added 3 lines` toggle and the code preview.
 *
 * @param {Array<object>} steps  replayed steps, mutated in place
 * @param {Array<object>} diffs  diffs collected from this turn's tool rows
 * @returns {Array<object>} diffs that no step claimed (rendered on their own)
 */
function attachRowDiffs(steps, diffs) {
  const used = new Set();

  for (const step of steps) {
    if (step?.type !== 'tool_call') continue;
    const target = step.result?.path ?? step.args?.path ?? step.args?.filePath ?? null;
    if (!target) continue;

    const i = diffs.findIndex((diff, idx) => !used.has(idx) && sameFile(target, diff?.filePath ?? diff?.fileName));
    if (i === -1) continue;

    // Recorded with its own diff: the tool row's copy is redundant, so it is
    // dropped rather than shipped twice and matched again in the browser.
    used.add(i);
    if (step.result?.diff) continue;

    step.result = { ...(step.result ?? {}), diff: diffs[i] };
  }

  return diffs.filter((_, idx) => !used.has(idx));
}

/**
 * Same file? A step's `path` may be absolute (an engine passes the resolved
 * path in its args) while the diff records the workspace-relative one.
 */
function sameFile(a, b) {
  if (!a || !b) return false;
  const norm = (p) => String(p).replace(/\\/g, '/');
  const na = norm(a);
  const nb = norm(b);
  return na === nb || na.endsWith(`/${nb}`) || nb.endsWith(`/${na}`);
}

/**
 * Fold raw `messages` rows into the bubbles the UI renders.
 *
 * Split out of the query so the shape a page reload gets can be checked without
 * a live database.
 *
 * @param {Array<{id, role, content, raw_message, meta, created_at}>} rows
 */
export function foldUiHistory(rows) {
  const out = [];
  let pendingCalls = [];   // tool calls awaiting the answer that used them
  let pendingDiffs = [];   // file diffs produced by those tool calls
  const callNames = new Map();   // tool_call_id → tool name
  const results = new Map();     // tool_call_id → compacted tool result

  for (const row of rows) {
    let raw = {};
    try {
      raw = typeof row.raw_message === 'string' ? JSON.parse(row.raw_message) : (row.raw_message || {});
    } catch { raw = {}; }

    if (row.role === 'tool') {
      // Tool payloads are trace detail, not bubbles — but a file diff belongs
      // to the answer that produced it, and the compacted result is what makes
      // the timeline look identical after a reload (Bash output, line counts,
      // snapshotId for the restore button).
      try {
        const result = typeof row.content === 'string' ? JSON.parse(row.content) : row.content;
        if (result?.diff?.diffLines?.length || result?.diff) pendingDiffs.push(result.diff);
        if (raw.tool_call_id) {
          results.set(raw.tool_call_id, compactToolResult(callNames.get(raw.tool_call_id), result));
        }
      } catch { /* non-JSON tool output: nothing to show */ }
      continue;
    }

    if (row.role === 'assistant') {
      const calls = Array.isArray(raw.tool_calls) ? raw.tool_calls : [];
      const text = typeof raw.content === 'string' ? raw.content.trim() : '';
      const meta = parseMeta(row.meta);
      const isError = Boolean(meta?.isError) || Boolean(raw.isError);
      // A turn recorded with its timeline replays verbatim (an OpenCode answer
      // carries both tool_calls and its recorded timeline).
      const hasRecorded = Array.isArray(meta?.timeline) && meta.timeline.length > 0;

      const mapped = calls.map((c) => {
        let args = c?.function?.arguments;
        if (typeof args === 'string') {
          try { args = JSON.parse(args); } catch { /* keep the raw string */ }
        }
        const name = c?.function?.name || 'tool';
        if (c?.id) callNames.set(c.id, name);
        return { name, args: args ?? {}, ...(c?.id ? { id: c.id } : {}) };
      });
      pendingCalls.push(...mapped);

      // An intermediate step (tool_calls with no recorded timeline) owns the
      // calls but no bubble of its own. Its intro text ("Baik, saya akan
      // buatkan...") is replayed in order from the answer row's recorded
      // timeline as a `text` segment; emitting a bubble here would both strand
      // it above the answer and drop it to the bottom of the turn. An empty
      // stray answer is skipped the same way.
      if (!text || (calls.length > 0 && !hasRecorded)) continue;

      // A turn recorded with its timeline (thought blocks + tool steps) replays
      // verbatim — that is what keeps the reloaded timeline identical to the
      // live stream, including the "Thought for Xs" rows. Rows written before
      // `meta` existed (or turns with no timeline) fall back to the legacy fold:
      // each call re-paired with its stored, compacted result.
      const recorded = stepsFromMeta(meta);
      // The closing answer is drawn as the bubble body. When the recorded
      // timeline ends with the very same passage (an engine that streamed it as
      // text), drop that trailing segment so the sentence is not shown twice.
      if (text && recorded.length > 0) {
        const last = recorded[recorded.length - 1];
        if (last.type === 'text' && last.content.trim() === text) recorded.pop();
      }
      let steps;
      if (recorded.length > 0) {
        // A `Write` / `Edit` row is only expandable when it carries a diff. New
        // turns store one in `meta`; older meta rows did not, so the full diff
        // from this turn's `tool` rows is attached here instead of being lost.
        // Consumed diffs are removed so the card is never drawn twice.
        pendingDiffs = attachRowDiffs(recorded, pendingDiffs);
        steps = recorded;
      } else {
        steps = pendingCalls.map(({ id, ...call }) => {
          const result = id ? results.get(id) : null;
          return {
            type: 'tool_call',
            tool: call.name,
            args: call.args ?? {},
            result: result ?? null,
            ...(result?.error ? { error: result.error } : {}),
          };
        });
      }

      out.push({
        id: row.id,
        role: 'assistant',
        content: text,
        ...(steps.length > 0 ? { steps } : {}),
        ...(pendingDiffs.length > 0 ? { diffs: pendingDiffs } : {}),
        ...(isError ? { isError: true } : {}),
        created_at: row.created_at,
      });
      pendingCalls = [];
      pendingDiffs = [];
      continue;
    }

    // user
    out.push({
      id: row.id,
      role: 'user',
      content: row.content ?? '',
      images: Array.isArray(raw.images) ? raw.images : [],
      created_at: row.created_at,
    });
    pendingCalls = [];   // stray calls from an abandoned turn
    pendingDiffs = [];
  }

  return out;
}

// Legacy helper kept for the final assistant text saved by chat.js
export async function saveMessage(sessionId, role, content) {
  return saveRawMessage(sessionId, { role, content: String(content) });
}
