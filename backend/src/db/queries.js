import { getPool } from './connection.js';
import crypto from 'crypto';

// ── Sessions ──────────────────────────────────────────────────────────────────

export async function createSession(title = 'New Chat') {
  const db = getPool();
  const id = crypto.randomUUID();
  await db.execute('INSERT INTO sessions (id, title) VALUES (?, ?)', [id, title]);
  return { id, title };
}

export async function getSession(sessionId) {
  const db = getPool();
  const [rows] = await db.execute('SELECT * FROM sessions WHERE id = ?', [sessionId]);
  return rows[0] || null;
}

export async function listSessions() {
  const db = getPool();
  const [rows] = await db.execute(
    'SELECT id, title, created_at, updated_at FROM sessions ORDER BY updated_at DESC'
  );
  return rows;
}

export async function updateSessionTitle(sessionId, title) {
  const db = getPool();
  await db.execute('UPDATE sessions SET title = ? WHERE id = ?', [title, sessionId]);
}

export async function deleteSession(sessionId) {
  const db = getPool();
  // Messages are cascade-deleted via FK.
  await db.execute('DELETE FROM sessions WHERE id = ?', [sessionId]);
}

// ── Messages ──────────────────────────────────────────────────────────────────

export async function saveMessage(sessionId, role, content) {
  const db = getPool();
  const [result] = await db.execute(
    'INSERT INTO messages (session_id, role, content) VALUES (?, ?, ?)',
    [sessionId, role, typeof content === 'string' ? content : JSON.stringify(content)]
  );
  return result.insertId;
}

export async function getMessages(sessionId) {
  const db = getPool();
  const [rows] = await db.execute(
    'SELECT id, role, content, created_at FROM messages WHERE session_id = ? ORDER BY id ASC',
    [sessionId]
  );
  return rows;
}

/**
 * Returns the conversation history in the OpenAI message format
 * so it can be passed directly to the agent loop as `history`.
 */
export async function getHistory(sessionId) {
  const rows = await getMessages(sessionId);
  return rows
    .filter((r) => r.role !== 'system')
    .map((r) => ({ role: r.role, content: r.content }));
}
