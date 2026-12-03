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

// A file diff is the only way the `Write` / `Edit` rows get their code preview
// back after a reload, so it is stored — but capped, because `messages.meta` is
// a JSON column and a 5k-line rewrite must not bloat every row. The card shows
// the head of the diff and says it was clipped (`DiffBody` reads `truncated`).
export const MAX_DIFF_CHARS = 16000;

const clipText = (value) => {
  const text = typeof value === 'string' ? value : String(value ?? '');
  return text.length > MAX_THOUGHT ? `${text.slice(0, MAX_THOUGHT)}…` : text;
};

/**
 * Shrink a diff to something worth storing, never to nothing.
 *
 * Keeps the summary numbers (`addedLines` / `removedLines` / `snapshotId`) whole
 * — those drive the `+3 -1` badge and the `Pulihkan` button — and drops the
 * trailing `diffLines` once the JSON would pass `MAX_DIFF_CHARS`.
 *
 * @param {object|null|undefined} diff
 * @returns {object|null} capped diff, or null when there is nothing to show
 */
export function capDiff(diff) {
  if (!diff || typeof diff !== 'object') return null;

  const base = {
    filePath: diff.filePath ?? null,
    fileName: diff.fileName ?? null,
    addedLines: diff.addedLines ?? null,
    removedLines: diff.removedLines ?? null,
    snapshotId: diff.snapshotId ?? null,
    ...(diff.created ? { created: true } : {}),
  };

  let kept = (Array.isArray(diff.diffLines) ? diff.diffLines : [])
    .map((line) => ({ type: line?.type ?? 'context', content: String(line?.content ?? '') }));
  if (kept.length === 0) return null;

  let truncated = Boolean(diff.truncated);
  const size = (lines) => JSON.stringify({ ...base, diffLines: lines, truncated }).length;
  const fits = (lines) => size(lines) <= MAX_DIFF_CHARS;

  // Drop from the tail: the head of a diff is what the card shows first.
  while (kept.length > 1 && !fits(kept)) {
    kept = kept.slice(0, Math.max(1, Math.floor(kept.length * 0.9)));
    truncated = true;
  }

  // A single enormous line still has to fit: clip its content, not the line.
  if (!fits(kept)) {
    const budget = Math.max(0, MAX_DIFF_CHARS - size([{ type: kept[0].type, content: '' }]) - 2);
    kept = [{ type: kept[0].type, content: `${kept[0].content.slice(0, budget)}…` }];
    truncated = true;
  }

  return { ...base, diffLines: kept, truncated };
}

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

        case 'text':
        case 'delta': {
          // Assistant prose that appears before / between tool calls. It is
          // streamed as its own event (`text`/`delta`) rather than folded into
          // the final answer, so the chronological order survives a reload
          // instead of dropping to the bottom of the turn.
          const chunk = typeof payload.text === 'string' ? payload.text
            : typeof payload.content === 'string' ? payload.content
              : typeof payload.delta === 'string' ? payload.delta : '';
          if (!chunk) break;
          closeThought(now());
          // Merge the deltas of one passage into a single segment: a per-token
          // event would otherwise store a segment per token.
          const last = steps[steps.length - 1];
          if (last && last.type === 'text') last.text = `${last.text}${chunk}`;
          else steps.push({ type: 'text', text: chunk, at: now() });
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
            const compact = compactToolResult(node.tool, payload.result);
            // The diff carries the line counts and the code preview the Write /
            // Edit rows fold out; the compact result drops it, so it is stored
            // here (capped) instead of being lost on reload.
            const diff = capDiff(payload.result?.diff);
            node.result = diff ? { ...(compact ?? {}), diff } : compact;
            node.error  = payload.error ?? payload.result?.error ?? null;
            node.status = node.error ? 'error' : 'done';
            const snapshotId = node.result?.snapshotId ?? node.result?.diff?.snapshotId ?? null;
            if (snapshotId) node.snapshotId = snapshotId;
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
 * A stored tool step back as the `result` the live stream carried.
 *
 * The recorded payload is the compact result plus the capped `diff`; the numbers
 * the Write / Edit rows read (`lineCount`, `added`, `removed`, `snapshotId`) are
 * copied onto it so a replayed step is shaped exactly like a live one.
 */
function restoreResult(step) {
  const stored = step?.result;
  if (!stored || typeof stored !== 'object') return stored ?? null;

  const diff = stored.diff ?? null;
  return {
    ...stored,
    ...(diff ? { diff } : {}),
    ...(stored.lineCount == null && diff?.addedLines != null ? { lineCount: diff.addedLines } : {}),
    ...(stored.added == null && diff?.addedLines != null ? { added: diff.addedLines } : {}),
    ...(stored.removed == null && diff?.removedLines != null ? { removed: diff.removedLines } : {}),
    ...(stored.snapshotId == null && diff?.snapshotId ? { snapshotId: diff.snapshotId } : {}),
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
    if (step?.type === 'text') {
      steps.push({ type: 'text', content: step.text ?? '' });
      continue;
    }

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
        result: restoreResult(step),
        ...(step.error ? { error: step.error } : {}),
        ...(step.snapshotId ? { snapshotId: step.snapshotId } : {}),
        ...(Number.isFinite(step.at) ? { at: step.at } : {}),
      });
    }
  }

  return steps;
}
