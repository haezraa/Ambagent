/**
 * src/tools/webSearch.js
 * ----------------------
 * Native-engine `websearch` tool: DuckDuckGo without an API key, same parser the
 * Ambagent Engine's MCP server uses (`src/mcp/websearchMcp.js`), so both engines
 * return the same shape of result.
 */

import { searchDuckDuckGo, formatSearchResults } from '../utils/webTools.js';

export const toolDefinition = {
  type: 'function',
  function: {
    name       : 'websearch',
    description:
      'Search the public web (DuckDuckGo) and return ranked results with title, URL and snippet. ' +
      'Use it for current facts, versions, error messages and anything outside the workspace. ' +
      'Fetch a result with webfetch when you need the full page.',
    parameters: {
      type      : 'object',
      properties: {
        query: {
          type       : 'string',
          description: 'The search query. Example: "express 5 async error handling".',
        },
        maxResults: {
          type       : 'integer',
          description: 'How many results to return (1-8, default 5).',
        },
      },
      required: ['query'],
    },
  },
};

/**
 * @param {{ query: string, maxResults?: number }} args
 */
export async function executeTool(args) {
  const query = typeof args?.query === 'string' ? args.query.trim() : '';
  if (!query) return { query, error: 'query is required (non-empty string).', results: [] };

  const search = await searchDuckDuckGo(query, { maxResults: args?.maxResults });
  if (!search.ok) return { query, error: search.error, results: [] };

  return {
    query,
    source  : search.source,
    count   : search.results.length,
    results : search.results,
    output  : formatSearchResults(search),
    summary : `${search.results.length} result${search.results.length === 1 ? '' : 's'} for "${query}" (${search.source})`,
  };
}
