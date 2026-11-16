import { getPool } from './connection.js';
import crypto from 'crypto';
import { defaultProjectRoot } from '../config/projectRoot.js';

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
    'SELECT id, title, project_path, created_at, updated_at FROM sessions ORDER BY updated_at DESC'
  );
  return rows;
}

export async function updateSessionTitle(sessionId, title) {
  const db = getPool();
  await db.execute('UPDATE sessions SET title = ? WHERE id = ?', [title, sessionId]);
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

// ── Messages ──────────────────────────────────────────────────────────────────

/**
 * Save a full OpenAI-format message object to the database.
 * The raw_message column stores the complete object (including tool_calls,
 * tool_call_id, name, etc.) so it can be reconstructed perfectly.
 *
 * @param {string} sessionId
 * @param {object} msgObject - Full OpenAI message: { role, content, tool_calls?, tool_call_id?, name? }
 */
export async function saveRawMessage(sessionId, msgObject) {
  const db = getPool();
  const content = typeof msgObject.content === 'string'
    ? msgObject.content
    : msgObject.content != null ? JSON.stringify(msgObject.content) : null;

  await db.execute(
    'INSERT INTO messages (session_id, role, content, raw_message) VALUES (?, ?, ?, ?)',
    [sessionId, msgObject.role, content, JSON.stringify(msgObject)]
  );
}

/**
 * Returns the full OpenAI-format conversation history reconstructed from raw_message.
 * Excludes system messages (they are rebuilt from scratch each request).
 * Safe to pass directly to the LLM as the `history` array.
 */
export async function getHistory(sessionId) {
  const db = getPool();
  const [rows] = await db.execute(
    'SELECT raw_message FROM messages WHERE session_id = ? AND role != ? ORDER BY id ASC',
    [sessionId, 'system']
  );

  return rows.map((row) => {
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

// Legacy helper kept for the final assistant text saved by chat.js
export async function saveMessage(sessionId, role, content) {
  return saveRawMessage(sessionId, { role, content: String(content) });
}
