/**
 * Compact a tool result down to the fields the agent timeline renders.
 *
 * `getUiHistory` folds these into the assistant bubble so a page reload draws
 * the same steps as the live SSE stream. The live payload is fine to ship whole,
 * but `read_file` returns up to 500 lines of file content — persisting that per
 * row (and re-reading it on every reload) is pure waste, so each tool declares
 * only what the UI shows.
 */

// ponytail: one cap for terminal output — raise it if a trace ever needs more.
const MAX_TEXT = 4000;
const MAX_ERROR = 500;

const clip = (value, max = MAX_TEXT) =>
  typeof value === 'string' && value.length > max ? `${value.slice(0, max)}\n… (dipotong)` : value;

// MCP servers this app registers. The Engine exposes their tools as
// `<server>_<tool>` (`websearch_websearch`) in traces, and as
// `mcp__<server>__<tool>` in permission ids — both fold back to `<tool>`.
const MCP_SERVERS = new Set(['websearch']);

/**
 * Fold an engine-specific tool id back to the shared short name.
 * @param {string} toolName
 * @returns {string}
 */
export function normalizeToolName(toolName) {
  const raw = String(toolName || '');
  const namespaced = /^mcp__([A-Za-z0-9_-]+)__(.+)$/.exec(raw);
  if (namespaced) return namespaced[2];
  const joined = /^([A-Za-z0-9_-]+)_([A-Za-z0-9_-]+)$/.exec(raw);
  if (joined && MCP_SERVERS.has(joined[1].toLowerCase())) return joined[2];
  return raw;
}

/**
 * @param {string} toolName
 * @param {object|null|undefined} result
 * @returns {object|null} UI-sized result, or null when there was none
 */
export function compactToolResult(toolName, result) {
  if (result == null) return null;
  if (typeof result !== 'object') return { output: clip(String(result)) };
  if (result.error) return { error: clip(String(result.error), MAX_ERROR) };

  const snapshotId = result.snapshotId ?? result.diff?.snapshotId ?? null;
  const path = result.path ?? result.deleted ?? null;

  // The Ambagent Engine reports MCP tools under their full id
  // (`websearch_websearch`, or `mcp__websearch__websearch` in older traces);
  // fold it back to the shared short name so the websearch summary below
  // matches, whatever the caller passed in.
  const name = normalizeToolName(toolName);

  switch (name) {
    case 'run_terminal':
    case 'shell':
      return {
        success: result.success,
        exitCode: result.exitCode,
        command: result.command,
        stdout: clip(result.stdout),
        stderr: clip(result.stderr),
        // The OpenCode engine reports terminal tools as a single `output` blob.
        output: clip(result.output),
      };

    case 'read_file':
      return { path, totalLines: result.totalLines, returnedLines: result.returnedLines };

    case 'write_file':
      return { path, lineCount: result.lineCount, bytesWritten: result.bytesWritten, snapshotId };

    case 'edit_file':
      return {
        path,
        totalLines: result.totalLines,
        added: result.diff?.addedLines,
        removed: result.diff?.removedLines,
        snapshotId,
      };

    case 'delete_file':
      return { path, deleted: result.deleted, type: result.type, snapshotId };

    case 'search_in_files':
    case 'search_files':
      return {
        query: result.query,
        totalMatches: result.totalMatches,
        returned: result.returned,
        filesScanned: result.filesScanned,
        truncated: result.truncated,
      };

    case 'webfetch':
    case 'web_fetch':
      return {
        url: result.url ?? null,
        finalUrl: result.finalUrl ?? result.url ?? null,
        status: result.status ?? null,
        contentType: result.contentType ?? null,
        truncated: Boolean(result.truncated),
        summary: typeof result.summary === 'string' ? clip(result.summary, MAX_ERROR) : undefined,
        output: clip(result.output ?? result.content),
      };

    case 'websearch':
    case 'web_search':
      return {
        query: result.query ?? null,
        source: result.source ?? null,
        count: result.count ?? (Array.isArray(result.results) ? result.results.length : undefined),
        results: Array.isArray(result.results)
          ? result.results.slice(0, 8).map((hit) => ({
            title: clip(String(hit?.title ?? ''), 200),
            url: clip(String(hit?.url ?? ''), 300),
            snippet: clip(String(hit?.snippet ?? ''), 300),
          }))
          : undefined,
        output: clip(result.output),
      };

    case 'list_directory':
      return { path, count: result.count };

    default:
      // Unknown tool (another engine's vocabulary: `write`, `edit`, `patch`, …):
      // keep the bits the trace can show — including the line counts the Write /
      // Edit rows fold out, which must survive a reload just like live.
      return {
        path,
        snapshotId,
        output: clip(result.output ?? result.content),
        ...(result.lineCount != null ? { lineCount: result.lineCount } : {}),
        ...(result.added != null || result.addedLines != null
          ? { added: result.added ?? result.addedLines } : {}),
        ...(result.removed != null || result.removedLines != null
          ? { removed: result.removed ?? result.removedLines } : {}),
      };
  }
}
