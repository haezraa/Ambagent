import fs from 'fs';
import path from 'path';
import { validatePath } from '../guardrails/enforcer.js';
import { buildLineDiff } from '../utils/diff.js';

export const toolDefinition = {
  type: 'function',
  function: {
    name: 'edit_file',
    description:
      'Replace specific lines in an existing file. ' +
      'Replaces lines from start_line to end_line (1-indexed, inclusive) with new_content. ' +
      'REQUIRES human approval before execution.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'File path relative to the project root.',
        },
        start_line: {
          type: 'integer',
          description: 'First line to replace (1-indexed, inclusive).',
        },
        end_line: {
          type: 'integer',
          description: 'Last line to replace (1-indexed, inclusive).',
        },
        new_content: {
          type: 'string',
          description: 'Replacement text for the specified line range.',
        },
      },
      required: ['path', 'start_line', 'end_line', 'new_content'],
    },
  },
};

export async function executeTool(args, projectRoot) {
  const { path: requestedPath, start_line, end_line, new_content } = args;

  const { valid, resolvedPath, resolvedRoot, error: pathError } = validatePath(requestedPath, projectRoot);
  if (!valid) return { error: `Invalid path: ${pathError}` };

  let raw;
  try {
    raw = await fs.promises.readFile(resolvedPath, 'utf8');
  } catch (_) {
    return { error: `File not found: "${requestedPath}"` };
  }

  const lines = raw.split('\n');
  const totalLines = lines.length;

  if (start_line < 1 || start_line > totalLines) {
    return { error: `start_line ${start_line} out of range (file has ${totalLines} lines).` };
  }
  if (end_line < start_line || end_line > totalLines) {
    return { error: `end_line ${end_line} out of range (file has ${totalLines} lines).` };
  }

  const before = lines.slice(0, start_line - 1);
  const after = lines.slice(end_line);
  const updated = [...before, ...new_content.split('\n'), ...after].join('\n');

  try {
    await fs.promises.writeFile(resolvedPath, updated, 'utf8');
  } catch (err) {
    return { error: `Failed to write file: ${err.message}` };
  }

  const relPath = path.relative(resolvedRoot, resolvedPath).replace(/\\/g, '/');
  const { addedLines, removedLines, diffLines, truncated } = buildLineDiff(raw, updated);

  return {
    success: true,
    path: relPath,
    linesReplaced: end_line - start_line + 1,
    totalLines: updated.split('\n').length,
    diff: {
      filePath: relPath,
      fileName: path.basename(resolvedPath),
      addedLines,
      removedLines,
      diffLines,
      truncated,
      created: false,
    },
  };
}
