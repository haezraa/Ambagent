/**
 * Split into lines, ignoring the phantom empty line a trailing newline creates
 * (otherwise every diff ends with a blank context row).
 */
function toLines(text) {
  const lines = String(text ?? '').split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/**
 * Line diff for the UI diff card.
 *
 * Deliberately simple: common prefix/suffix are stripped, the differing middle
 * is emitted as removes-then-adds, and `contextLines` of surrounding lines are
 * kept on each side. That is accurate for the edits this agent makes and stays
 * O(n) on big files (no LCS matrix — `ponytail:` swap in a real Myers diff if
 * intra-block interleaving ever matters).
 *
 * @param {string} oldText
 * @param {string} newText
 * @param {{contextLines?: number, maxLines?: number}} [opts]
 * @returns {{addedLines:number, removedLines:number, diffLines:Array<{type:'context'|'add'|'remove', content:string}>, truncated:boolean}}
 */
export function buildLineDiff(oldText, newText, opts = {}) {
  const contextLines = opts.contextLines ?? 3;
  const maxLines = opts.maxLines ?? 400;

  const a = toLines(oldText);
  const b = toLines(newText);

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;

  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) { endA--; endB--; }

  const removed = a.slice(start, endA + 1);
  const added = b.slice(start, endB + 1);

  const lines = [];
  const ctxBefore = a.slice(Math.max(0, start - contextLines), start);
  for (const content of ctxBefore) lines.push({ type: 'context', content });

  if (removed.length > 0 || added.length > 0) {
    for (const content of removed) lines.push({ type: 'remove', content });
    for (const content of added) lines.push({ type: 'add', content });
  }

  const ctxAfter = a.slice(endA + 1, Math.min(a.length, endA + 1 + contextLines));
  for (const content of ctxAfter) lines.push({ type: 'context', content });

  const truncated = lines.length > maxLines;
  return {
    addedLines: added.length,
    removedLines: removed.length,
    diffLines: truncated ? lines.slice(0, maxLines) : lines,
    truncated,
  };
}