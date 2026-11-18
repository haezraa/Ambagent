/**
 * src/tools/searchInFiles.js
 * --------------------------
 * Implements the `search_in_files` tool: grep-like content search across the
 * workspace so a small local model can locate symbols without reading whole
 * files one by one.
 *
 * Exports:
 *   toolDefinition  — OpenAI function-calling schema.
 *   executeTool     — Async handler returning compact "path:line: text" rows.
 */

import fs   from 'fs';
import path from 'path';
import { validatePath } from '../guardrails/enforcer.js';

// Directories skipped entirely (build output, deps, VCS, uploads).
const IGNORED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', 'uploads', '__pycache__', '.cache',
]);

const MAX_FILES_SCANNED = 10000;   // hard stop for pathological trees
const MAX_MATCH_LINES    = 60;     // output cap — protects small local contexts
const MAX_LINE_CHARS     = 220;    // truncate very long source lines
const MAX_FILE_BYTES     = 512 * 1024;

// ── Tool Definition ───────────────────────────────────────────────────────────

export const toolDefinition = {
  type: 'function',
  function: {
    name       : 'search_in_files',
    description:
      'Search the TEXT CONTENT of files inside the project (like grep). ' +
      'Returns compact matches as "relative/path.js:42: <line>". ' +
      `Maximum ${MAX_MATCH_LINES} matching lines per call. ` +
      'Use this to find function/class definitions, variables, API routes, ' +
      'CSS classes or error messages before reading whole files.',
    parameters: {
      type      : 'object',
      properties: {
        query: {
          type       : 'string',
          description: 'Keyword or regex pattern to find in file contents. Example: "function runAgentLoop".',
        },
        subpath: {
          type       : 'string',
          description: 'Optional. Sub-directory of the project root to narrow the search. Defaults to ".".',
        },
        isRegex: {
          type       : 'boolean',
          description: 'Treat `query` as a Regular Expression. Default false (plain text).',
        },
        caseSensitive: {
          type       : 'boolean',
          description: 'Case-sensitive matching. Default false.',
        },
      },
      required: ['query'],
    },
  },
};

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Binary sniff: a NUL byte in the first chunk means "not text". */
function looksBinary(buffer) {
  const probe = buffer.length > 8192 ? buffer.subarray(0, 8192) : buffer;
  return probe.includes(0);
}

function buildMatcher(query, isRegex, caseSensitive) {
  if (isRegex) {
    try {
      return new RegExp(query, caseSensitive ? '' : 'i');
    } catch (err) {
      return { error: `Invalid regex "${query}": ${err.message}` };
    }
  }
  const needle = caseSensitive ? query : query.toLowerCase();
  return {
    test(line) {
      const hay = caseSensitive ? line : line.toLowerCase();
      return hay.includes(needle);
    },
  };
}

// ── Executor ──────────────────────────────────────────────────────────────────

/**
 * @param {{ query: string, subpath?: string, isRegex?: boolean, caseSensitive?: boolean }} args
 * @param {string} projectRoot  Session workspace root (absolute).
 */
export async function executeTool(args, projectRoot) {
  const query = typeof args?.query === 'string' ? args.query : '';
  if (!query.trim()) return { error: 'query is required (non-empty string).', matches: [] };

  const subpath       = typeof args?.subpath === 'string' && args.subpath.trim() ? args.subpath.trim() : '.';
  const isRegex       = Boolean(args?.isRegex);
  const caseSensitive = Boolean(args?.caseSensitive);

  // 1. Workspace confinement — same guard as every other tool.
  const { valid, resolvedPath: searchRoot, error: pathError } = validatePath(subpath, projectRoot);
  if (!valid) return { error: `Invalid subpath: ${pathError}`, matches: [] };

  let rootStat;
  try {
    rootStat = await fs.promises.stat(searchRoot);
  } catch {
    return { error: `subpath not found: ${subpath}`, matches: [] };
  }
  if (!rootStat.isDirectory()) {
    return { error: `subpath is not a directory: ${subpath}`, matches: [] };
  }

  // 2. Build matcher once.
  const matcher = buildMatcher(query, isRegex, caseSensitive);
  if (matcher.error) return { error: matcher.error, matches: [] };

  // 3. Depth-first walk with caps.
  const matches      = [];
  let filesScanned   = 0;
  let totalMatches   = 0;
  let cappedByFiles  = false;

  const stack = [searchRoot];

  while (stack.length > 0) {
    const dir = stack.pop();

    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;   // unreadable directory — skip silently
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) stack.push(full);
        continue;
      }
      if (!entry.isFile()) continue;

      if (++filesScanned > MAX_FILES_SCANNED) { cappedByFiles = true; break; }

      let buffer;
      try {
        const stat = await fs.promises.stat(full);
        if (stat.size > MAX_FILE_BYTES) continue;
        buffer = await fs.promises.readFile(full);
      } catch {
        continue;
      }
      if (looksBinary(buffer)) continue;

      const lines = buffer.toString('utf8').split(/\r?\n/);
      const relPath = path.relative(projectRoot, full).replace(/\\/g, '/');

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const hit = matcher.test(line);
        if (!hit) continue;

        totalMatches++;
        if (matches.length < MAX_MATCH_LINES) {
          const text = line.length > MAX_LINE_CHARS ? line.slice(0, MAX_LINE_CHARS) + '…' : line;
          matches.push(`${relPath}:${i + 1}: ${text.trim()}`);
        }
      }
    }

    if (cappedByFiles) break;
  }

  // 4. Compact, LLM-friendly payload.
  const truncated = totalMatches > matches.length;
  const notes = [];
  if (cappedByFiles) notes.push(`Scan stopped at ${MAX_FILES_SCANNED} files — narrow subpath.`);
  if (truncated)    notes.push(`Showing first ${matches.length} lines. Refine query or subpath for the rest.`);

  const header =
    `${totalMatches} match${totalMatches === 1 ? '' : 'es'} in ${filesScanned} file` +
    `${filesScanned === 1 ? '' : 's'} scanned` +
    ` (query: ${isRegex ? 'regex ' : ''}"${query}"${caseSensitive ? ', case-sensitive' : ''})`;

  return {
    query,
    totalMatches,
    returned:  matches.length,
    filesScanned,
    truncated,
    ...(notes.length ? { note: notes.join(' ') } : {}),
    summary: `${header}${totalMatches === 0 ? ' — no match' : ''}`,
    results: matches.join('\n'),
  };
}