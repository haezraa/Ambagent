import { toolDefinition as readFileDef,      executeTool as executeReadFile      } from './readFile.js';
import { toolDefinition as searchFilesDef,   executeTool as executeSearchFiles   } from './searchFiles.js';
import { toolDefinition as searchInFilesDef, executeTool as executeSearchInFiles } from './searchInFiles.js';
import { toolDefinition as listDirectoryDef, executeTool as executeListDirectory } from './listDirectory.js';
import { toolDefinition as writeFileDef,     executeTool as executeWriteFile     } from './writeFile.js';
import { toolDefinition as editFileDef,      executeTool as executeEditFile      } from './editFile.js';
import { toolDefinition as runTerminalDef,   executeTool as executeRunTerminal   } from './runTerminal.js';
import { toolDefinition as deleteFileDef,    executeTool as executeDeleteFile    } from './deleteFile.js';
import { toolDefinition as webFetchDef,      executeTool as executeWebFetch      } from './webFetch.js';
import { toolDefinition as webSearchDef,     executeTool as executeWebSearch     } from './webSearch.js';

export const allToolDefinitions = [
  readFileDef,
  searchFilesDef,
  searchInFilesDef,
  listDirectoryDef,
  writeFileDef,
  editFileDef,
  runTerminalDef,
  deleteFileDef,
  webFetchDef,
  webSearchDef,
];

const TOOL_MAP = new Map([
  ['read_file',       executeReadFile],
  ['search_files',    executeSearchFiles],
  ['search_in_files', executeSearchInFiles],
  ['list_directory',  executeListDirectory],
  ['write_file',      executeWriteFile],
  ['edit_file',       executeEditFile],
  ['run_terminal',    executeRunTerminal],
  ['delete_file',     executeDeleteFile],
  ['webfetch',        executeWebFetch],
  ['websearch',       executeWebSearch],
]);

export async function executeTool(toolName, args, projectRoot) {
  const handler = TOOL_MAP.get(toolName);
  if (!handler) {
    return {
      error: `Unknown tool "${toolName}". Available: ${[...TOOL_MAP.keys()].join(', ')}.`,
    };
  }
  // The workspace is per-session and must always be supplied explicitly.
  if (!projectRoot || typeof projectRoot !== 'string') {
    return { error: 'No active project workspace for this session. Set a workspace folder first.' };
  }
  return handler(args, projectRoot);
}
