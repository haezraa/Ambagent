import fs from 'fs';
import path from 'path';
import { validatePath } from '../guardrails/enforcer.js';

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

  try {
    await fs.promises.mkdir(path.dirname(resolvedPath), { recursive: true });
    await fs.promises.writeFile(resolvedPath, content, 'utf8');
  } catch (err) {
    return { error: `Failed to write file: ${err.message}` };
  }

  return {
    success: true,
    path: path.relative(resolvedRoot, resolvedPath).replace(/\\/g, '/'),
    bytesWritten: Buffer.byteLength(content, 'utf8'),
  };
}
