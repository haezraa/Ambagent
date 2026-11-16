/**
 * src/tools/readFile.js
 * ---------------------
 * Implements the `read_file` tool that lets the agent read source files
 * within the project directory.
 *
 * Exports:
 *   toolDefinition  — OpenAI function-calling schema.
 *   executeTool     — Async handler that reads the file and returns its content.
 */

import fs   from 'fs';
import path from 'path';
import { validatePath } from '../guardrails/enforcer.js';

// Maximum number of lines returned in a single call.
// Prevents flooding the LLM context window with huge files.
const MAX_LINES = 500;

// ── Tool Definition (OpenAI function-calling schema) ─────────────────────────

/**
 * OpenAI-compatible tool definition object for `read_file`.
 * This is sent to the LLM so it knows how to call the tool.
 */
export const toolDefinition = {
  type: 'function',
  function: {
    name       : 'read_file',
    description:
      'Read the contents of a text file inside the project. ' +
      'Returns the file content as a string. ' +
      'Optionally restricts output to a range of lines (1-indexed, inclusive). ' +
      'Maximum 500 lines per call.',
    parameters: {
      type      : 'object',
      properties: {
        path: {
          type       : 'string',
          description:
            'Path to the file, relative to the project root. ' +
            'Example: "src/app.js" or "logs/error.log".',
        },
        start_line: {
          type       : 'integer',
          description:
            'Optional. First line to return (1-indexed, inclusive). ' +
            'Defaults to 1 (the start of the file).',
        },
        end_line: {
          type       : 'integer',
          description:
            'Optional. Last line to return (1-indexed, inclusive). ' +
            'Defaults to the end of the file (capped at start_line + 499).',
        },
      },
      required: ['path'],
    },
  },
};

// ── Tool Executor ─────────────────────────────────────────────────────────────

/**
 * Execute the `read_file` tool.
 *
 * @param {object} args
 * @param {string}  args.path        - File path (relative to projectRoot).
 * @param {number} [args.start_line] - Start line (1-indexed). Defaults to 1.
 * @param {number} [args.end_line]   - End line (1-indexed, inclusive).
 * @param {string} projectRoot       - Absolute path of the project root.
 *
 * @returns {Promise<object>} On success: { content, totalLines, returnedLines, path }
 *                            On error:   { error: string }
 */
export async function executeTool(args, projectRoot) {
  const { path: requestedPath, start_line, end_line } = args;

  // ── 1. Validate the requested path ──────────────────────────────────────
  const { valid, resolvedPath, resolvedRoot, error: pathError } = validatePath(requestedPath, projectRoot);
  if (!valid) {
    return { error: `Invalid path: ${pathError}` };
  }

  // ── 2. Check the file exists and is a regular file ───────────────────────
  let stat;
  try {
    stat = await fs.promises.stat(resolvedPath);
  } catch (_) {
    return { error: `File not found: "${requestedPath}"` };
  }

  if (!stat.isFile()) {
    return { error: `"${requestedPath}" is not a regular file (it may be a directory).` };
  }

  // ── 3. Read the file ─────────────────────────────────────────────────────
  let rawContent;
  try {
    rawContent = await fs.promises.readFile(resolvedPath, 'utf8');
  } catch (err) {
    return { error: `Failed to read "${requestedPath}": ${err.message}` };
  }

  // ── 4. Slice to requested line range ─────────────────────────────────────
  const allLines  = rawContent.split('\n');
  const totalLines = allLines.length;

  // Convert 1-indexed user values to 0-indexed array positions.
  const startIdx = start_line != null ? Math.max(0, start_line - 1) : 0;
  let   endIdx   = end_line   != null ? Math.min(end_line, totalLines) : totalLines;

  // Enforce maximum-line cap.
  if (endIdx - startIdx > MAX_LINES) {
    endIdx = startIdx + MAX_LINES;
  }

  const slicedLines   = allLines.slice(startIdx, endIdx);
  const returnedLines = slicedLines.length;
  const content       = slicedLines.join('\n');

  // Include a note when output was truncated.
  const truncationNote =
    endIdx < totalLines
      ? `\n\n[Output truncated: showing lines ${startIdx + 1}–${endIdx} of ${totalLines} total]`
      : '';

  return {
    content       : content + truncationNote,
    totalLines,
    returnedLines,
    path          : path.relative(resolvedRoot, resolvedPath).replace(/\\/g, '/'),
  };
}
