/**
 * src/tools/searchFiles.js
 * ------------------------
 * Implements the `search_files` tool that lets the agent find files inside
 * the project using glob patterns.
 *
 * Exports:
 *   toolDefinition  — OpenAI function-calling schema.
 *   executeTool     — Async handler that runs fast-glob and returns matches.
 */

import fg   from 'fast-glob';
import path from 'path';
import { validatePath } from '../guardrails/enforcer.js';

// Maximum number of file paths returned per search to avoid overwhelming
// the LLM context window.
const MAX_RESULTS = 50;

// ── Tool Definition ───────────────────────────────────────────────────────────

/**
 * OpenAI-compatible tool definition object for `search_files`.
 */
export const toolDefinition = {
  type: 'function',
  function: {
    name       : 'search_files',
    description:
      'Search for files inside the project using a glob pattern. ' +
      'Returns a list of matching file paths (relative to the project root). ' +
      'Maximum 50 results per call.',
    parameters: {
      type      : 'object',
      properties: {
        pattern: {
          type       : 'string',
          description:
            'Glob pattern to match against file paths. ' +
            'Examples: "**/*.js" (all JS files), "src/**/*.ts" (TypeScript in src/), ' +
            '"**/error*.log" (error log files).',
        },
        directory: {
          type       : 'string',
          description:
            'Optional. Sub-directory of the project root to search within. ' +
            'Defaults to the project root itself. ' +
            'Example: "src/config".',
        },
      },
      required: ['pattern'],
    },
  },
};

// ── Tool Executor ─────────────────────────────────────────────────────────────

/**
 * Execute the `search_files` tool.
 *
 * @param {object} args
 * @param {string}  args.pattern   - Glob pattern.
 * @param {string} [args.directory]- Sub-directory to search within.
 * @param {string} projectRoot     - Absolute path of the project root.
 *
 * @returns {Promise<object>} On success: { files: string[], count: number }
 *                            On error:   { error: string, files: [] }
 */
export async function executeTool(args, projectRoot) {
  const { pattern, directory } = args;

  if (!pattern || typeof pattern !== 'string' || pattern.trim() === '') {
    return { error: 'pattern is required and must be a non-empty string.', files: [] };
  }

  // ── 1. Resolve search root (project root or a validated sub-directory) ────
  const rootCheck = validatePath('.', projectRoot);
  if (!rootCheck.valid) {
    return { error: `Invalid project workspace: ${rootCheck.error}`, files: [] };
  }
  const resolvedRoot = rootCheck.resolvedRoot;
  let searchRoot = resolvedRoot;

  if (directory) {
    const { valid, resolvedPath, error: pathError } = validatePath(directory, projectRoot);
    if (!valid) {
      return { error: `Invalid directory: ${pathError}`, files: [] };
    }
    searchRoot = resolvedPath;
  }

  // ── 2. Run fast-glob ─────────────────────────────────────────────────────
  let rawResults;
  try {
    rawResults = await fg(pattern, {
      cwd      : searchRoot,
      onlyFiles: true,        // Return files only, not directories.
      dot      : true,        // Include dot-files (e.g., .env.example).
      absolute : false,       // Return paths relative to cwd (searchRoot).
      followSymbolicLinks: false,
    });
  } catch (err) {
    return {
      error: `fast-glob failed with pattern "${pattern}": ${err.message}`,
      files: [],
    };
  }

  // ── 3. Enforce result cap ────────────────────────────────────────────────
  const capped  = rawResults.slice(0, MAX_RESULTS);
  const wasCapped = rawResults.length > MAX_RESULTS;

  // ── 4. Make paths relative to projectRoot (not necessarily searchRoot) ───
  const relativeFiles = capped.map((f) => {
    // fast-glob already gives us paths relative to searchRoot;
    // we need them relative to projectRoot.
    const absolute = path.join(searchRoot, f);
    return path.relative(resolvedRoot, absolute).replace(/\\/g, '/');
  });

  return {
    files: relativeFiles,
    count: relativeFiles.length,
    ...(wasCapped ? { note: `Results capped at ${MAX_RESULTS}. Refine your pattern for more targeted results.` } : {}),
  };
}
