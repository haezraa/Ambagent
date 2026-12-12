/**
 * Fold a message's raw tool trace into the flat node list the agent timeline
 * renders.
 *
 * Two producers feed this:
 *   - live SSE — separate `tool_call` and `tool_result` steps, each timestamped
 *     with `at` (epoch ms) as it arrives, and thoughts timed by the gap to the
 *     next step;
 *   - a reloaded history message — the turn's recorded timeline replayed by
 *     `getUiHistory` (see backend/src/utils/turnTimeline.js): thoughts already
 *     carry `durationMs`, tool calls already carry their compacted `result`.
 */

const KIND = {
  run_terminal: 'bash', shell: 'bash', bash: 'bash',
  read_file: 'read',
  search_in_files: 'search', search_files: 'search', grep: 'search', glob: 'search',
  list_directory: 'list', list: 'list', ls: 'list',
  write_file: 'write', write: 'write',
  edit_file: 'edit', edit: 'edit', patch: 'edit', multiedit: 'edit',
  delete_file: 'delete', delete: 'delete', rm: 'delete',
  webfetch: 'fetch', web_fetch: 'fetch',
  websearch: 'websearch', web_search: 'websearch',
};

const LABEL = {
  bash: 'Bash', read: 'Read', search: 'Search', list: 'List',
  write: 'Write', edit: 'Edit', delete: 'Delete',
  fetch: 'Fetch', websearch: 'Search web',
};

// MCP servers this app registers. The engine names their tools
// `<server>_<tool>` (`websearch_websearch`) in traces and
// `mcp__<server>__<tool>` in permission ids; both fold back to `<tool>`.
const MCP_SERVERS = new Set(['websearch']);

/**
 * The engine exposes `websearch` over MCP; the timeline should never print that
 * internal id, so `mcp__websearch__websearch` and `websearch_websearch` both
 * collapse back to the bare tool name.
 */
export function normalizeToolName(toolName) {
  const name = String(toolName || '');
  const mcp = name.match(/^mcp__[a-z0-9_-]+__(.+)$/i);
  if (mcp) return mcp[1];
  const joined = name.match(/^([a-z0-9_-]+)_([a-z0-9_-]+)$/i);
  if (joined && MCP_SERVERS.has(joined[1].toLowerCase())) return joined[2];
  return name;
}

const firstOf = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== '') ?? null;

function nodeFor(tool, args = {}, at = null) {
  const name = normalizeToolName(tool);
  const kind = KIND[name] || 'tool';
  return {
    kind,
    tool: name,
    label: LABEL[kind] || name,
    args: args || {},
    at,
    result: null,
    error: null,
    diff: null,
    status: 'pending',
  };
}

function attachResult(node, result, error) {
  // A compacted result from history is `{ error }`; live results carry the full payload.
  node.result = result ?? null;
  node.error = error || result?.error || null;
}

/** Everything the row needs, resolved once so the render stays dumb. */
function describe(node) {
  const { args = {}, result, error } = node;
  const diff = node.diff || result?.diff || null;
  const path = firstOf(args.path, args.filePath, args.file_path, result?.path, result?.deleted);

  return {
    path,
    diff,
    snapshotId: firstOf(result?.snapshotId, result?.diff?.snapshotId, diff?.snapshotId),
    input: firstOf(args.command, args.cmd, args.script),
    output: firstOf(result?.stdout, result?.stderr, result?.output),
    query: firstOf(args.query, args.pattern, args.search, result?.query),
    url: firstOf(args.url, args.URL, args.href, result?.url, result?.finalUrl),
    status: firstOf(result?.status),
    source: firstOf(result?.source),
    count: firstOf(result?.totalMatches, result?.count, result?.returned),
    lineCount: firstOf(result?.lineCount, result?.diff?.addedLines),
    added: firstOf(result?.added, result?.diff?.addedLines),
    removed: firstOf(result?.removed, result?.diff?.removedLines),
    totalLines: firstOf(result?.totalLines),
    error,
  };
}

/**
 * @param {Array} trace  message.toolTrace
 * @param {Array} diffs  message.diffs (history keeps diffs outside the trace)
 * @param {number|null} now  epoch ms the message finished, for the last thought's duration
 * @returns {Array} timeline nodes, oldest first
 */
export function buildTimeline(trace, diffs, now = null) {
  const nodes = [];
  let open = null;   // tool call still waiting for its result

  for (const step of Array.isArray(trace) ? trace : []) {
    if (step?.type === 'text') {
      // Assistant prose that streamed before / between tool calls. Kept in
      // order on the rail so it stays above the Write/Edit card it introduces
      // rather than dropping to the bottom as the closing answer.
      nodes.push({ kind: 'text', text: String(step.content ?? ''), at: step.at ?? null });
      continue;
    }
    if (step?.type === 'thinking') {
      nodes.push({
        kind: 'thought',
        text: String(step.content ?? ''),
        at: step.at ?? null,
        // A reloaded step carries the duration measured while streaming (see
        // backend/src/utils/turnTimeline.js); the live stream has none and falls
        // back to the `at` deltas below.
        ...(Number.isFinite(step.durationMs) ? { durationMs: step.durationMs } : {}),
      });
      continue;
    }
    if (step?.type === 'tool_call') {
      const node = nodeFor(step.tool, step.args, step.at);
      if (step.result) attachResult(node, step.result, step.error);
      nodes.push(node);
      open = node;
      continue;
    }
    if (step?.type === 'tool_result') {
      // Node names are normalised (an MCP id such as `mcp__websearch__websearch`
      // becomes `websearch`), so the result must be matched on the same form or
      // the row never leaves its pending state.
      const tool = normalizeToolName(step.tool);
      const node = open && open.tool === tool
        ? open
        : nodes.find((n) => n.kind !== 'thought' && n.kind !== 'diff' && n.tool === tool && !n.result);
      if (!node) continue;   // result with no call (older rows): nothing to show
      attachResult(node, step.result, step.error);
      open = null;
    }
  }

  // Match each noticed diff to the step that produced it; anything left over is
  // rendered on its own so a diff is never silently dropped. Paths are compared
  // by suffix too: an engine reports the resolved absolute path in `args` while
  // the diff keeps the workspace-relative one, and an exact match would strand
  // the diff under its own node instead of inside the Write / Edit row.
  const left = Array.isArray(diffs) ? diffs.filter(Boolean).slice() : [];
  const normPath = (p) => String(p).replace(/\\/g, '/');
  const sameFile = (a, b) => {
    if (!a || !b) return false;
    const na = normPath(a);
    const nb = normPath(b);
    return na === nb || na.endsWith(`/${nb}`) || nb.endsWith(`/${na}`);
  };

  for (const node of nodes) {
    if (node.kind === 'thought' || node.diff || !node.args) continue;
    const path = describe(node).path;
    if (!path) continue;
    const i = left.findIndex((d) => sameFile(d.filePath, path) || sameFile(d.fileName, path));
    if (i !== -1) { node.diff = left[i]; left.splice(i, 1); }
  }
  for (const diff of left) nodes.push({ kind: 'diff', tool: null, label: 'Diff', diff, result: null, error: null, status: 'done' });

  for (const [i, node] of nodes.entries()) {
    if (node.kind === 'thought' || node.kind === 'text') {
      if (node.durationMs > 0) {
        // Replayed from the DB: the duration was frozen when the turn ended, so
        // the row reads the same after a reload as it did live.
        node.seconds = Math.max(1, Math.round(node.durationMs / 1000));
        continue;
      }
      const end = nodes[i + 1]?.at ?? now;
      if (node.at && end && end > node.at) node.seconds = Math.max(1, Math.round((end - node.at) / 1000));
      continue;
    }
    node.view = describe(node);
    node.status = node.error ? 'error' : node.result ? 'done' : (node.kind === 'diff' ? 'done' : 'running');
  }

  return nodes;
}

/**
 * How many file-changing tool calls the conversation has already produced.
 *
 * The right-hand file explorer watches this number: a new value means the
 * agent just wrote/edited/deleted something, so the tree and the open file are
 * worth refetching. Monotonic on purpose — every landed change bumps it, even
 * a second edit to the same file.
 */
const MUTATING = new Set(['write', 'edit', 'delete']);

export function mutationCount(messages = []) {
  let count = 0;
  for (const message of messages) {
    for (const step of message?.toolTrace || []) {
      if (!MUTATING.has(KIND[step.tool])) continue;
      if (step.type === 'tool_call') continue;        // wait for the result
      if (step.error || step.type === 'thinking') continue;
      count++;
    }
  }
  return count;
}
