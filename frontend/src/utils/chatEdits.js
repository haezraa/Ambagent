/**
 * Pure list surgery for Retry / Edit. Lives outside useChat so the slicing rules
 * can be tested without a DOM or a live SSE stream.
 *
 * `id` is the bubble id (client uuid for live messages, String(db id) for
 * history), `dbId` the MySQL row id when the message is persisted.
 */

const indexOfId = (messages, id) => messages.findIndex((m) => m.id === id);

/**
 * Edit drops the edited message and every turn after it — the prompt is resent
 * as a brand new message, so keeping the old one would duplicate it.
 *
 * @returns {{ list: Array, target: object|null }} target is the user message to resend.
 */
export function sliceForEdit(messages, id) {
  const idx = indexOfId(messages, id);
  if (idx === -1) return { list: messages, target: null };
  const target = messages[idx];
  if (target.role !== 'user') return { list: messages, target: null };
  return { list: messages.slice(0, idx), target };
}

/**
 * Retry re-runs a turn: the answer being retried (plus anything after it) goes
 * away, and the user prompt that started that turn is sent again.
 *
 * @returns {{ list: Array, prompt: object|null }} prompt is the owning user message.
 */
export function sliceForRetry(messages, id) {
  const idx = indexOfId(messages, id);
  if (idx === -1) return { list: messages, prompt: null };

  for (let i = idx - 1; i >= 0; i--) {
    if (messages[i].role === 'user') {
      return { list: messages.slice(0, i), prompt: messages[i] };
    }
  }
  // An assistant bubble with no user turn above it has nothing to resend.
  return { list: messages, prompt: null };
}
