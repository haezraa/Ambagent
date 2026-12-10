#!/usr/bin/env node
/**
 * src/mcp/websearchMcp.js
 * -----------------------
 * Zero-dependency stdio MCP server that gives the Ambagent Engine its
 * `websearch` tool without a paid search API key.
 *
 * The engine spawns it as a local MCP server (`mcp.servers.websearch`) with this
 * file's absolute path, speaks newline-delimited JSON-RPC 2.0 over stdio, and
 * exposes the tool to the model as `mcp__websearch__websearch`.
 *
 * Only `node:` builtins plus `../utils/webTools.js` are used, so it runs from a
 * checkout with no install step and no API key.
 */

import path from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

import { searchDuckDuckGo, formatSearchResults, clampToolText } from '../utils/webTools.js';

const SERVER_INFO = { name: 'ambagent-websearch', version: '1.0.0' };
const DEFAULT_PROTOCOL = '2025-06-18';
const MAX_RESULTS = 5;

/** Models call this tool with `query`, `q` or `search_query`; accept all three. */
function readQuery(args) {
  for (const key of ['query', 'q', 'search_query']) {
    const value = args?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

const TOOL = {
  name       : 'websearch',
  description:
    'Search the public web (DuckDuckGo) and return ranked results with title, URL and snippet. ' +
    'Use it for current facts, library/version questions, error messages and anything outside the workspace. ' +
    'Then call webfetch on a result URL when you need the full page.',
  inputSchema: {
    type      : 'object',
    properties: {
      query: {
        type       : 'string',
        description: 'The search query, in natural language or keywords. Example: "node 24 fetch timeout AbortSignal".',
      },
      maxResults: {
        type       : 'integer',
        description: `How many results to return (1-${MAX_RESULTS}, default 5).`,
        minimum    : 1,
        maximum    : MAX_RESULTS,
      },
      q: {
        type       : 'string',
        description: 'Alias for query.',
      },
      search_query: {
        type       : 'string',
        description: 'Alias for query.',
      },
    },
    required: [],
  },
};

const textResult = (text, isError = false) => ({
  content: [{ type: 'text', text }],
  ...(isError ? { isError: true } : {}),
});

/**
 * Answer one JSON-RPC message.
 *
 * Exported so the backend self-tests can drive the protocol without spawning a
 * process. Notifications (no `id`) return null: MCP expects no reply to them.
 *
 * @returns {Promise<object|null>} the response, or null for a notification
 */
export async function handleMessage(message) {
  if (!message || typeof message !== 'object' || typeof message.method !== 'string') return null;
  const { id, method, params } = message;
  const isNotification = id === undefined || id === null;

  const reply = (result) => (isNotification ? null : { jsonrpc: '2.0', id, result });
  const fail = (code, message_, data) => (isNotification
    ? null
    : { jsonrpc: '2.0', id, error: { code, message: message_, ...(data ? { data } : {}) } });

  switch (method) {
    case 'initialize': {
      const requested = params?.protocolVersion;
      return reply({
        protocolVersion: typeof requested === 'string' && requested ? requested : DEFAULT_PROTOCOL,
        capabilities   : { tools: {} },
        serverInfo     : SERVER_INFO,
      });
    }

    case 'ping':
      return reply({});

    case 'tools/list':
      return reply({ tools: [TOOL] });

    case 'tools/call': {
      const name = params?.name;
      if (name !== TOOL.name) return fail(-32602, `Unknown tool "${name}".`);
      const args = params?.arguments || {};
      const query = readQuery(args);
      if (!query) {
        return reply(textResult(
          'query is required (non-empty string). Call websearch with {"query": "<what to search>"}.',
          true,
        ));
      }

      const search = await searchDuckDuckGo(query, { maxResults: args.maxResults });
      if (!search.ok) return reply(textResult(search.error, true));
      return reply(textResult(clampToolText(formatSearchResults(search))));
    }

    // Notifications the client may send; acknowledging silently is enough.
    case 'notifications/initialized':
    case 'notifications/cancelled':
    case 'initialized':
      return null;

    default:
      return fail(-32601, `Method not found: ${method}`);
  }
}

function isEntryPoint() {
  const invoked = process.argv[1];
  if (!invoked) return false;
  try {
    return pathToFileURL(path.resolve(invoked)).href === import.meta.url;
  } catch {
    return false;
  }
}

function main() {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const write = (payload) => process.stdout.write(`${JSON.stringify(payload)}\n`);

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message;
    try {
      message = JSON.parse(trimmed);
    } catch {
      write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    handleMessage(message)
      .then((response) => { if (response) write(response); })
      .catch((err) => {
        if (message?.id != null) {
          write({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: err?.message || String(err) } });
        }
      });
  });
}

if (isEntryPoint()) main();
