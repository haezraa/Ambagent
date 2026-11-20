import fs from 'fs';
import path from 'path';
import { validatePath } from '../guardrails/enforcer.js';
import { buildLineDiff } from '../utils/diff.js';

export const toolDefinition = {
  type: 'function',
  function: {
    name: 'write_file',
    description:
      'Create a new file or overwrite an existing file inside the project with the given content. ' +
      'REQUIRES human approval before execution.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'File path relative to the project root. Example: "src/utils/helper.js".',
        },
        content: {
          type: 'string',
          description: 'Full content to write into the file.',
        },
      },
      required: ['path', 'content'],
    },
  },
};

export async function executeTool(args, projectRoot) {
  const { path: requestedPath, content } = args;

  const { valid, resolvedPath, resolvedRoot, error: pathError } = validatePath(requestedPath, projectRoot);
  if (!valid) return { error: `Invalid path: ${pathError}` };

  // Snapshot the previous content so the UI can show a real diff.
  let previous = null;
  let existed = false;
  try {
    previous = await fs.promises.readFile(resolvedPath, 'utf8');
    existed = true;
  } catch (_) {
    previous = null;   // new file
  }

  try {
    await fs.promises.mkdir(path.dirname(resolvedPath), { recursive: true });
    await fs.promises.writeFile(resolvedPath, content, 'utf8');
  } catch (err) {
    return { error: `Failed to write file: ${err.message}` };
  }

  const relPath = path.relative(resolvedRoot, resolvedPath).replace(/\\/g, '/');
  const { addedLines, removedLines, diffLines, truncated } = buildLineDiff(existed ? previous : '', content);

  return {
    success: true,
    path: relPath,
    lineCount: content.split('\n').length,
    bytesWritten: Buffer.byteLength(content, 'utf8'),
    diff: {
      filePath: relPath,
      fileName: path.basename(resolvedPath),
      addedLines,
      removedLines,
      diffLines,
      truncated,
      created: !existed,
    },
  };
}
