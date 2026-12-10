/**
 * src/tools/webFetch.js
 * ---------------------
 * Native-engine `webfetch` tool: fetch one public URL and hand the model its
 * readable text. Mirrors the built-in `webfetch` the Ambagent Engine offers, so a
 * turn behaves the same in `native` mode and after an engine fallback.
 *
 * No API key. SSRF: loopback/private hosts are refused outright (the guardrail
 * asks first in every mode, and this is the second line of defence).
 */

import { fetchUrl, parseHttpUrl, isPrivateHost, MAX_TOOL_CHARS } from '../utils/webTools.js';

const MAX_CHARS = MAX_TOOL_CHARS;

export const toolDefinition = {
  type: 'function',
  function: {
    name       : 'webfetch',
    description:
      'Fetch a public web page (http/https) and return its readable text. ' +
      `Content is capped at ${MAX_CHARS} characters. ` +
      'Use webfetch on a URL returned by websearch, or on a documentation page the user names. ' +
      'Private and loopback addresses are refused.',
    parameters: {
      type      : 'object',
      properties: {
        url: {
          type       : 'string',
          description: 'Absolute http(s) URL to fetch. Example: "https://nodejs.org/api/fetch.html".',
        },
      },
      required: ['url'],
    },
  },
};

/**
 * @param {{ url: string }} args
 */
export async function executeTool(args) {
  const rawUrl = typeof args?.url === 'string' ? args.url.trim() : '';
  const parsed = parseHttpUrl(rawUrl);
  if (parsed.error) return { url: rawUrl, error: parsed.error };
  if (isPrivateHost(parsed.url.hostname)) {
    return {
      url  : parsed.url.toString(),
      error: `Refusing to fetch a private/loopback host (${parsed.url.hostname}).`,
    };
  }

  const result = await fetchUrl(parsed.url.toString());
  if (!result.ok) return { url: result.url, error: result.error };

  const body = result.text.length > MAX_CHARS
    ? `${result.text.slice(0, MAX_CHARS)}\n… (dipotong)`
    : result.text;

  return {
    url        : result.url,
    finalUrl   : result.finalUrl,
    status     : result.status,
    contentType: result.contentType,
    truncated  : result.truncated || result.text.length > MAX_CHARS,
    output     : body,
    summary    : `Fetched ${result.finalUrl} (HTTP ${result.status}, ${result.contentType || 'unknown type'}, ${body.length} chars).`,
  };
}
