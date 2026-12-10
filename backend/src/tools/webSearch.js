/**
 * src/tools/webSearch.js
 * ----------------------
 * Native-engine `websearch` tool: DuckDuckGo without an API key, same parser the
 * Ambagent Engine's MCP server uses (`src/mcp/websearchMcp.js`), so both engines
 * return the same shape of result.
 */

import { searchDuckDuckGo, formatSearchResults, clampToolText } from '../utils/webTools.js';

/** Models call this tool with `query`, `q` or `search_query`; accept all three. */
function readQuery(args) {
  for (const key of ['query', 'q', 'search_query']) {
    const value = args?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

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
        q: {
          type       : 'string',
          description: 'Alias for query.',
        },
        search_query: {
          type       : 'string',
          description: 'Alias for query.',
        },
        maxResults: {
          type       : 'integer',
          description: 'How many results to return (1-5, default 5).',
        },
      },
      required: [],
    },
  },
};

/**
 * @param {{ query?: string, q?: string, search_query?: string, maxResults?: number }} args
 */
export async function executeTool(args) {
  const query = readQuery(args);
  if (!query) {
    return {
      query,
      error  : 'query is required (non-empty string). Call websearch with {"query": "<what to search>"}.',
      results: [],
    };
  }

  const search = await searchDuckDuckGo(query, { maxResults: args?.maxResults });
  if (!search.ok) return { query, error: search.error, results: [] };

  return {
    query,
    source  : search.source,
    count   : search.results.length,
    results : search.results,
    output  : clampToolText(formatSearchResults(search)),
    summary : `${search.results.length} result${search.results.length === 1 ? '' : 's'} for "${query}" (${search.source})`,
  };
}
