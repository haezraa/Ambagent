import fs   from 'fs';
import path from 'path';
import { validatePath } from '../guardrails/enforcer.js';

export const toolDefinition = {
  type: 'function',
  function: {
    name: 'delete_file',
    description:
      'Delete a file or an empty directory inside the project. ' +
      'REQUIRES human approval before execution. ' +
      'Use recursive: true to delete a non-empty directory and all its contents.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Path to the file or directory, relative to the project root.',
        },
        recursive: {
          type: 'boolean',
          description:
            'If true, delete a directory and all its contents (like rm -rf). ' +
            'Defaults to false. Only use when explicitly asked by the user.',
        },
      },
      required: ['path'],
    },
  },
};

export async function executeTool(args, projectRoot) {
  const { path: requestedPath, recursive = false } = args;

  const { valid, resolvedPath, resolvedRoot, error: pathError } = validatePath(requestedPath, projectRoot);
  if (!valid) return { error: `Invalid path: ${pathError}` };

  // Refuse to delete the project root itself
  if (resolvedPath === resolvedRoot) {
    return { error: 'Deleting the project root is not allowed.' };
  }

  let stat;
  try {
    stat = await fs.promises.stat(resolvedPath);
  } catch (_) {
    return { error: `Path not found: "${requestedPath}"` };
  }

  try {
    if (stat.isDirectory()) {
      await fs.promises.rm(resolvedPath, { recursive, force: false });
    } else {
      await fs.promises.unlink(resolvedPath);
    }
  } catch (err) {
    if (err.code === 'ENOTEMPTY') {
      return { error: `Directory "${requestedPath}" is not empty. Set recursive: true to delete it and its contents.` };
    }
    return { error: `Failed to delete "${requestedPath}": ${err.message}` };
  }

  return {
    success: true,
    deleted: path.relative(resolvedRoot, resolvedPath).replace(/\\/g, '/'),
    type   : stat.isDirectory() ? 'directory' : 'file',
  };
}
