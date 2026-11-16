import fs from 'fs';
import path from 'path';
import { validatePath } from '../guardrails/enforcer.js';

export const toolDefinition = {
  type: 'function',
  function: {
    name: 'list_directory',
    description:
      'List files and subdirectories inside a directory within the project. ' +
      'Returns names, types (file/directory), and sizes.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description:
            'Directory path relative to the project root. ' +
            'Use "." or "" for the project root itself.',
        },
      },
      required: ['path'],
    },
  },
};

export async function executeTool(args, projectRoot) {
  const { path: requestedPath } = args;
  const targetPath = requestedPath === '' ? '.' : requestedPath;

  const { valid, resolvedPath, resolvedRoot, error: pathError } = validatePath(targetPath, projectRoot);
  if (!valid) return { error: `Invalid path: ${pathError}` };

  let stat;
  try {
    stat = await fs.promises.stat(resolvedPath);
  } catch (_) {
    return { error: `Path not found: "${requestedPath}"` };
  }

  if (!stat.isDirectory()) {
    return { error: `"${requestedPath}" is not a directory.` };
  }

  let entries;
  try {
    entries = await fs.promises.readdir(resolvedPath, { withFileTypes: true });
  } catch (err) {
    return { error: `Failed to read directory: ${err.message}` };
  }

  const items = await Promise.all(
    entries.map(async (entry) => {
      const item = { name: entry.name, type: entry.isDirectory() ? 'directory' : 'file' };
      if (entry.isFile()) {
        try {
          const s = await fs.promises.stat(path.join(resolvedPath, entry.name));
          item.size = s.size;
        } catch (_) {}
      }
      return item;
    })
  );

  return {
    path: path.relative(resolvedRoot, resolvedPath).replace(/\\/g, '/') || '.',
    items,
    count: items.length,
  };
}
