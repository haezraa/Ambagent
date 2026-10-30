/**
 * src/tools/registry.js
 * ---------------------
 * Central registry of all tools available to the agent.
 *
 * Exports:
 *   allToolDefinitions — Array of OpenAI tool-definition objects sent to the LLM.
 *   executeTool        — Dispatcher: given a tool name and args, calls the right handler.
 *
 * To add a new tool:
 *   1. Create src/tools/<yourTool>.js with toolDefinition + executeTool exports.
 *   2. Import them here and add to the arrays below.
 */

import { toolDefinition as readFileDef,    executeTool as executeReadFile    } from './readFile.js';
import { toolDefinition as searchFilesDef, executeTool as executeSearchFiles } from './searchFiles.js';

// ── All tool definitions (sent to LLM in every request) ──────────────────────

/**
 * Array of OpenAI function-calling tool definition objects.
 * The LLM uses these to know which tools it can invoke and what arguments
 * each tool expects.
 */
export const allToolDefinitions = [
  readFileDef,
  searchFilesDef,
];

// ── Tool dispatcher ───────────────────────────────────────────────────────────

// Map of tool name → executor function for O(1) lookup.
const TOOL_MAP = new Map([
  ['read_file',    executeReadFile],
  ['search_files', executeSearchFiles],
]);

/**
 * Dispatch a tool call to the appropriate handler.
 *
 * @param {string} toolName    - Name of the tool (must match a key in TOOL_MAP).
 * @param {object} args        - Arguments parsed from the LLM tool_call.
 * @param {string} projectRoot - Absolute project root forwarded to each tool.
 *
 * @returns {Promise<object>} The tool result object (shape varies per tool).
 * @throws  {Error}           If toolName is not registered.
 */
export async function executeTool(toolName, args, projectRoot) {
  const handler = TOOL_MAP.get(toolName);

  if (!handler) {
    // Return a structured error so the agent loop can forward it to the LLM
    // rather than crashing the server.
    return {
      error: `Unknown tool "${toolName}". Available tools: ${[...TOOL_MAP.keys()].join(', ')}.`,
    };
  }

  return handler(args, projectRoot);
}
