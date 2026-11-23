/**
 * scripts/selftest-retry-edit.mjs
 * -------------------------------
 * Covers the DB half of Retry / Edit:
 *
 *   - `deleteMessagesFrom` (src/db/queries.js) — the truncate itself, against a
 *     stub pool, so ownership rejection and the `session_id = ? AND id >= ?`
 *     range can be checked without MySQL.
 *   - the wiring that makes it reachable: the DELETE route, the `message_saved`
 *     SSE event carrying real row ids, and the client id echo that ties a live
 *     bubble to its row.
 *
 * Run: node scripts/selftest-retry-edit.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { deleteMessagesFrom } from '../src/db/queries.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKEND = path.resolve(HERE, '..');
const FRONTEND = path.resolve(BACKEND, '..', 'frontend');

const src = (rel) => fs.readFileSync(path.join(BACKEND, rel), 'utf8');
const feSrc = (rel) => fs.readFileSync(path.join(FRONTEND, rel), 'utf8');

let failures = 0;
function check(label, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
}

/** Minimal stand-in for the mysql2 pool: records statements, returns canned rows. */
function stubPool({ rows = [], affectedRows = 0 } = {}) {
  const calls = [];
  return {
    calls,
    execute: async (sql, params) => {
      calls.push({ sql, params });
      return /^\s*SELECT/i.test(sql)
        ? [rows, []]
        : [{ affectedRows }, []];
    },
  };
}

// ── deleteMessagesFrom ───────────────────────────────────────────────────────

{
  const db = stubPool({ rows: [{ id: 42 }], affectedRows: 3 });
  const out = await deleteMessagesFrom('sess-1', 42, db);
  check('truncate: ok + affectedRows reported', out.ok === true && out.deleted === 3);
  check('truncate: ownership probed before deleting', /SELECT id FROM messages WHERE id = \? AND session_id = \?/.test(db.calls[0].sql));
  check('truncate: probe params are (messageId, sessionId)', db.calls[0].params[0] === 42 && db.calls[0].params[1] === 'sess-1');
  check('truncate: delete covers the tail of the session', /DELETE FROM messages WHERE session_id = \? AND id >= \?/.test(db.calls[1].sql));
  check('truncate: delete params are (sessionId, messageId)', db.calls[1].params[0] === 'sess-1' && db.calls[1].params[1] === 42);
}

{
  // A messageId belonging to another session must never open the range.
  const db = stubPool({ rows: [] });
  const out = await deleteMessagesFrom('sess-1', 99, db);
  check('truncate: foreign messageId rejected', out.ok === false && out.reason === 'message_not_in_session');
  check('truncate: nothing deleted on rejection', db.calls.length === 1 && db.calls.every((c) => /^SELECT/i.test(c.sql.trim())));
}

// ── Route + persistence wiring ───────────────────────────────────────────────

const chat = src('src/routes/chat.js');
check('route: DELETE .../messages/from/:messageId registered', /chatRouter\.delete\('\/sessions\/:id\/messages\/from\/:messageId'/.test(chat));
check('route: messageId validated as positive integer', /Number\.parseInt\(req\.params\.messageId, 10\)/.test(chat) && /messageId <= 0/.test(chat));
check('route: 404 when the message is not in the session', /Message not found in this session/.test(chat));
check('chat: clientMessageId accepted from the request body', /req\.body\?\.clientMessageId/.test(chat));
check('chat: user row id echoed as message_saved', /emit\('message_saved', \{ role: 'user', messageId: userMessageId, clientMessageId \}\)/.test(chat));
check('chat: error reply row id echoed too', /emit\('message_saved', \{ role: 'assistant', messageId: errorId \}\)/.test(chat));
check('chat: opencode turn emits the assistant row id', /persistOpencodeTurn\(sessionId, out, emit, timeline\.meta\(\)\)/.test(chat) && /emit\?\.\('message_saved', \{ role: 'assistant', messageId: assistantId \}\)/.test(chat));

const queries = src('src/db/queries.js');
check('queries: saveRawMessage returns insertId', /return result\?\.insertId \?\? null;/.test(queries));
check('queries: history reads the messages table (truncate cleans LLM context)', /FROM messages WHERE session_id = \? AND role != \?/.test(queries));
check('queries: UI history selects id (truncate target after reload)', /SELECT id, role, content, raw_message, meta, created_at FROM messages/.test(queries));

const loop = src('src/agent/agentLoop.js');
check('agentLoop: persist forwards the row id', /const isBubble = msgObject\.role === 'assistant' \|\| msgObject\.role === 'user';/.test(loop) && /if \(messageId && isBubble\) emit\('message_saved', \{ role: msgObject\.role, messageId \}\)/.test(loop));

// ── Frontend wiring ─────────────────────────────────────────────────────────

const useChat = feSrc('src/hooks/useChat.js');
const bubble = feSrc('src/components/MessageBubble.jsx');
const window_ = feSrc('src/components/ChatWindow.jsx');

check('useChat: handles message_saved', /case 'message_saved':/.test(useChat));
check('useChat: user row id matched by client id', /updateMessage\(data\.clientMessageId/.test(useChat));
check('useChat: history messages keep their DB id', /dbId: m\.id \?\? null/.test(useChat));
check('useChat: live user message sends clientMessageId', /clientMessageId: userId/.test(useChat));
check('useChat: truncate hits the DELETE route', /messages\/from\/\$\{dbId\}`/.test(useChat));
check('useChat: edit truncates before resending', /await truncateFrom\(sessionId, target\.dbId\);\s*\n\s*setMessages\(list\);/.test(useChat));
check('useChat: retry resends the owning user prompt', /await truncateFrom\(sessionId, prompt\.dbId\);/.test(useChat) && /sendMessage\(prompt\.content \|\| '', prompt\.images \|\| \[\]\)/.test(useChat));
check('useChat: both actions exposed to the UI', /editMessage, retryMessage,/.test(useChat));

check('bubble: retry disabled while streaming', /disabled=\{disabled \|\| isStreaming\}/.test(bubble));
check('bubble: edit affordance only on user bubbles', /title="Edit"/.test(bubble));
check('bubble: Ctrl+Enter sends, Esc cancels', /e\.ctrlKey \|\| e\.metaKey/.test(bubble) && /e\.key === 'Escape'/.test(bubble));
check('chat window: actions wired to the hook', /onEdit=\{editMessage\}/.test(window_) && /onRetry=\{retryMessage\}/.test(window_) && /disabled=\{isLoading\}/.test(window_));

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
