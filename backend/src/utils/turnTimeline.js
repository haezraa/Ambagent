/**
 * Timeline of one assistant turn.
 *
 * The live SSE stream is the only place a turn's thought blocks and their
 * timings exist, so the very same events that reach the browser are folded here
 * into a small `meta.timeline` payload. `getUiHistory` replays it on reload,
 * which is what makes the reloaded Vertical Agentic Timeline (rail, dots,
 * "Thought for Xs", timestamp) identical to the live one.
 *
 * Two halves, both pure so the cycle can be checked without a database:
 *   - `createTurnRecorder()` watches the emitted events and produces the payload
 *     that is written to `messages.meta`;
 *   - `stepsFromMeta()` turns that payload back into the exact step shape the
 *     frontend consumes from the live stream (`message.toolTrace`).
 */

import { compactToolResult } from './toolSummary.js';

// One thought block is a sentence or two; anything longer is a model dumping its
// whole reasoning, which the collapsed row never shows.
const MAX_THOUGHT = 2000;

const clipText = (value) => {
  const text = typeof value === 'string' ? value : String(value ?? '');
  return text.length > MAX_THOUGHT ? `${text.slice(0, MAX_THOUGHT)}…` : text;
};

/**
 * @param {{ now?: () => number }} [options] injectable clock, for tests
 * @returns {{observe(type: string, payload?: object): void, meta(): object|null, reset(): void}}
 */
export function createTurnRecorder({ now = Date.now } = {}) {
  let steps = [];
  let openThought = null;

  /** A thought's duration is the wait until the next step (or the answer). */
  const closeThought = (at) => {
    if (!openThought) return;
    openThought.durationMs = Math.max(0, at - openThought.at);
    openThought = null;
  };

  return {
    observe(type, payload = {}) {
      switch (type) {
        case 'thinking': {
          closeThought(now());
          const at = now();
          openThought = { type: 'thought', text: clipText(payload.content), at };
          steps.push(openThought);
          break;
        }

        case 'tool_call': {
          closeThought(now());
          steps.push({
            type     : 'tool',
            tool     : payload.tool,
            args     : payload.args ?? {},
            at       : now(),
            result   : null,
            error    : null,
            status   : 'running',
          });
          break;
        }

        case 'tool_result': {
          // Pair with the newest call of the same tool that has no result yet —
          // the same re-pairing `buildTimeline` does live, including the
          // "two calls in a row, results out of order" case.
          for (let i = steps.length - 1; i >= 0; i--) {
            const node = steps[i];
            if (node.type !== 'tool' || node.tool !== payload.tool) continue;
            if (node.status !== 'running' || node.result != null) continue;
            node.result = compactToolResult(node.tool, payload.result);
            node.error  = payload.error ?? payload.result?.error ?? null;
            node.status = node.error ? 'error' : 'done';
            if (node.result?.snapshotId) node.snapshotId = node.result.snapshotId;
            break;
          }
          break;
        }

        default:
          // approval_*, token, done, message_saved … carry no timeline node.
          break;
      }
    },

    /**
     * Payload for `messages.meta`, or null when the turn produced no timeline
     * (nothing worth replaying → the row keeps its legacy `toolCalls` fold).
     */
    meta() {
      closeThought(now());
      return steps.length > 0 ? { timeline: steps } : null;
    },

    /** A failed engine falls back to the native loop mid-turn: drop its steps. */
    reset() {
      steps = [];
      openThought = null;
    },
  };
}

/**
 * Replay a stored `meta` payload as UI trace steps.
 *
 * The shape matches what the frontend appends from the live stream, so a
 * reloaded bubble renders through exactly the same `buildTimeline` path.
 *
 * @param {object|null|undefined} meta   parsed `messages.meta`
 * @returns {Array<object>} steps (empty when there is nothing recorded)
 */
export function stepsFromMeta(meta) {
  const timeline = Array.isArray(meta?.timeline) ? meta.timeline : [];
  const steps = [];

  for (const step of timeline) {
    if (step?.type === 'thought') {
      steps.push({
        type: 'thinking',
        content: step.text ?? '',
        // Frozen at record time: the live step has no duration yet and derives
        // it from the `at` deltas, which a replay has no "next event" for.
        ...(Number.isFinite(step.durationMs) ? { durationMs: step.durationMs } : {}),
        ...(Number.isFinite(step.at) ? { at: step.at } : {}),
      });
      continue;
    }

    if (step?.type === 'tool') {
      steps.push({
        type  : 'tool_call',
        tool  : step.tool,
        args  : step.args ?? {},
        result: step.result ?? null,
        ...(step.error ? { error: step.error } : {}),
        ...(step.snapshotId ? { snapshotId: step.snapshotId } : {}),
        ...(Number.isFinite(step.at) ? { at: step.at } : {}),
      });
    }
  }

  return steps;
}
