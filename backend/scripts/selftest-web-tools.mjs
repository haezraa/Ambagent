/**
 * Self-test for the key-less web tools.
 *
 * Covers the three new units behind `webfetch`/`websearch`:
 *   - src/utils/webTools.js      — DDG parsing, HTML → text, URL/private-host guards
 *   - src/tools/webFetch.js      — native `webfetch` (fetch is stubbed; no network)
 *   - src/tools/webSearch.js     — native `websearch`
 *   - src/mcp/websearchMcp.js    — the stdio MCP server's JSON-RPC answers
 *   - src/utils/toolSummary.js   — url/query survive the trip to the timeline
 *
 * Run: node scripts/selftest-web-tools.mjs
 */

import assert from 'node:assert/strict';

import {
  parseDuckDuckGoHtml,
  htmlToText,
  isPrivateHost,
  parseHttpUrl,
  formatSearchResults,
  clampToolText,
} from '../src/utils/webTools.js';
import { executeTool as executeWebFetch, toolDefinition as webFetchDef } from '../src/tools/webFetch.js';
import { executeTool as executeWebSearch, toolDefinition as webSearchDef } from '../src/tools/webSearch.js';
import { handleMessage } from '../src/mcp/websearchMcp.js';
import { compactToolResult } from '../src/utils/toolSummary.js';

let failures = 0;
const check = (label, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? ` :: ${extra}` : ''}`);
  if (!ok) failures++;
};
const section = (title) => console.log(`\n— ${title} —`);

// ── DDG result page parsing ──────────────────────────────────────────────────

const RESULT_PAGE = `
<html><body>
<div class="result results_links results_links_deep web-result">
  <div class="links_main links_deep result__body">
    <h2 class="result__title">
      <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fnodejs.org%2Fapi%2Ffetch.html&amp;rut=abc">Using the Fetch API &amp; timeouts</a>
    </h2>
    <a class="result__snippet" href="#">The <b>fetch</b> API in Node 24 &amp; later supports <b>AbortSignal.timeout()</b>.</a>
  </div>
</div>
<div class="result results_links">
  <h2><a class="result__a" href="https://developer.mozilla.org/en-US/docs/Web/API/fetch">fetch() — MDN Web Docs</a></h2>
  <a class="result__snippet" href="#">Fetching resources across the network.</a>
</div>
<div class="nav-link"><a class="result__a" href="https://duckduckgo.com/y.js?ad=1">sponsor</a></div>
</body></html>`;

section('parseDuckDuckGoHtml');
{
  const results = parseDuckDuckGoHtml(RESULT_PAGE);
  check('finds the two organic results', results.length === 2, `${results.length}`);
  check('unwraps the /l/?uddg= redirect', results[0]?.url === 'https://nodejs.org/api/fetch.html', results[0]?.url);
  check('decodes entities in the title', results[0]?.title === 'Using the Fetch API & timeouts', results[0]?.title);
  check('keeps the snippet', /AbortSignal\.timeout\(\)/.test(results[0]?.snippet || ''), results[0]?.snippet);
  check('keeps a direct https href', results[1]?.url === 'https://developer.mozilla.org/en-US/docs/Web/API/fetch', results[1]?.url);
  check('respects maxResults', parseDuckDuckGoHtml(RESULT_PAGE, { maxResults: 1 }).length === 1);
  check('no results → empty array', parseDuckDuckGoHtml('<html><body>no results</body></html>').length === 0);
}

section('htmlToText');
{
  check('drops tags and scripts', htmlToText('<p>Hello&nbsp;<b>world</b></p><script>evil()</script>') === 'Hello world');
  check('keeps block boundaries as newlines', /a\n\n?b/.test(htmlToText('<div>a</div><div>b</div>')));
}

// ── URL + private-host guards ────────────────────────────────────────────────

section('isPrivateHost');
for (const host of ['localhost', '127.0.0.1', '10.0.0.5', '192.168.1.10', '172.16.4.4', '169.254.1.1', '::1', 'fd00::1', 'app.local']) {
  check(`private: ${host}`, isPrivateHost(host) === true);
}
for (const host of ['nodejs.org', 'example.com', '8.8.8.8', '172.32.0.1', '172.15.255.255']) {
  check(`public: ${host}`, isPrivateHost(host) === false);
}

section('parseHttpUrl');
check('accepts https', parseHttpUrl('https://example.com/a').url?.hostname === 'example.com');
check('rejects file://', Boolean(parseHttpUrl('file:///etc/passwd').error));
check('rejects javascript:', Boolean(parseHttpUrl('javascript:alert(1)').error));
check('rejects garbage', Boolean(parseHttpUrl('not a url').error));

// ── Native webfetch / websearch (fetch stubbed) ──────────────────────────────

section('native webfetch');
const realFetch = globalThis.fetch;
const calls = [];
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), init });
  return new Response(
    '<html><head><title>x</title><script>no()</script></head><body><h1>Docs</h1><p>Body &amp; text</p></body></html>',
    { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
  );
};

{
  const ok = await executeWebFetch({ url: 'https://example.com/docs' });
  check('returns readable text', /Docs/.test(ok.output || '') && !/<h1>/.test(ok.output || ''), ok.output?.slice(0, 60));
  check('reports status', ok.status === 200);
  check('summarises the fetch', /example\.com/.test(ok.summary || ''), ok.summary);

  const loopback = await executeWebFetch({ url: 'http://127.0.0.1:3000/admin' });
  check('refuses loopback', Boolean(loopback.error) && /private\/loopback/.test(loopback.error), loopback.error);

  const lan = await executeWebFetch({ url: 'http://192.168.0.2/' });
  check('refuses the LAN', Boolean(lan.error));

  const bad = await executeWebFetch({ url: 'file:///C:/Windows/win.ini' });
  check('refuses non-http schemes', Boolean(bad.error), bad.error);

  calls.length = 0;
  globalThis.fetch = async () => new Response('nope', { status: 500, statusText: 'Server Error' });
  const failed = await executeWebFetch({ url: 'https://example.com/boom' });
  check('reports HTTP failures', /HTTP 500/.test(failed.error || ''), failed.error);
}

section('native websearch');
{
  globalThis.fetch = async () => new Response(RESULT_PAGE, { status: 200, headers: { 'content-type': 'text/html' } });
  const ok = await executeWebSearch({ query: 'node fetch timeout' });
  check('returns results', Array.isArray(ok.results) && ok.results.length === 2, `${ok.results?.length}`);
  check('formats the output', /Search results for "node fetch timeout"/.test(ok.output || ''));
  check('summarises the search', /2 results/.test(ok.summary || ''), ok.summary);

  const empty = await executeWebSearch({ query: '   ' });
  check('rejects an empty query', Boolean(empty.error));

  const aliased = await executeWebSearch({ q: 'node fetch timeout' });
  check('accepts the q alias', !aliased.error && Array.isArray(aliased.results), aliased.error || aliased.summary);
  const aliasedSnake = await executeWebSearch({ search_query: 'node fetch timeout' });
  check('accepts the search_query alias', !aliasedSnake.error && Array.isArray(aliasedSnake.results), aliasedSnake.error || aliasedSnake.summary);
  check('clamps the model-facing output to 3500 chars', clampToolText('x'.repeat(4000)).length <= 3500 + 80);

  globalThis.fetch = async () => { throw new Error('getaddrinfo ENOTFOUND duckduckgo.com'); };
  const offline = await executeWebSearch({ query: 'anything' });
  check('reports a network failure', /DuckDuckGo search failed/.test(offline.error || ''), offline.error);
}
globalThis.fetch = realFetch;

// ── MCP server protocol ──────────────────────────────────────────────────────

section('websearchMcp JSON-RPC');
{
  const init = await handleMessage({
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
  });
  check('initialize echoes the protocol', init?.result?.protocolVersion === '2025-06-18');
  check('initialize advertises tools', init?.result?.capabilities?.tools != null);
  check('initialize names the server', typeof init?.result?.serverInfo?.name === 'string');

  const list = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  check('tools/list exposes `websearch`', list?.result?.tools?.[0]?.name === 'websearch');
  check('tool schema accepts query aliases (required dropped)', Array.isArray(list?.result?.tools?.[0]?.inputSchema?.required) && list.result.tools[0].inputSchema.required.length === 0);

  const ping = await handleMessage({ jsonrpc: '2.0', id: 3, method: 'ping' });
  check('ping answers', ping?.result != null);

  const notification = await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' });
  check('notifications get no reply', notification === null);

  const unknown = await handleMessage({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'nope', arguments: {} } });
  check('unknown tool → JSON-RPC error', unknown?.error?.code === -32602);

  const noQuery = await handleMessage({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'websearch', arguments: {} } });
  check('missing query → isError result', noQuery?.result?.isError === true);

  const unknownMethod = await handleMessage({ jsonrpc: '2.0', id: 6, method: 'resources/list' });
  check('unknown method → -32601', unknownMethod?.error?.code === -32601);
}

// ── Tool definitions + result compaction ─────────────────────────────────────

section('definitions and compaction');
check('webfetch definition is a function tool', webFetchDef.type === 'function' && webFetchDef.function.name === 'webfetch');
check('websearch definition is a function tool', webSearchDef.type === 'function' && webSearchDef.function.name === 'websearch');

{
  const compactFetch = compactToolResult('webfetch', {
    url: 'https://example.com/a', finalUrl: 'https://example.com/b', status: 200,
    contentType: 'text/html', output: 'body', truncated: false, summary: 'Fetched',
  });
  check('compaction keeps the url', compactFetch?.url === 'https://example.com/a');
  check('compaction keeps the final url', compactFetch?.finalUrl === 'https://example.com/b');
  check('compaction keeps the status', compactFetch?.status === 200);

  const compactSearch = compactToolResult('websearch', {
    query: 'node fetch', source: 'duckduckgo-html', count: 1,
    results: [{ title: 'T', url: 'https://x.test', snippet: 'S' }], output: 'o',
  });
  check('compaction keeps the query', compactSearch?.query === 'node fetch');
  check('compaction keeps the hits', compactSearch?.results?.[0]?.url === 'https://x.test');
  check('compaction keeps the hit count', compactSearch?.count === 1);
}

section('formatSearchResults');
{
  const text = formatSearchResults({ query: 'q', source: 'duckduckgo-html', results: [{ title: 'A', url: 'https://a.test', snippet: '' }] });
  assert.ok(text.includes('1. A'));
  check('numbered list with url', text.includes('https://a.test') && text.includes('Search results for "q"'));
}

section('engine runtime config');
{
  // Needs a configured LLM provider, so it reports a skip instead of failing on
  // a checkout that has never been configured.
  try {
    const { buildServerConfig } = await import('../src/agent/opencodeBridge.js');

    const ask = buildServerConfig({ network: 'ask' });
    check('engine registers the websearch MCP server', Boolean(ask.config.mcp?.servers?.websearch), JSON.stringify(ask.config.mcp?.servers?.websearch?.type));
    const cmd = ask.config.mcp?.servers?.websearch?.command || [];
    check('MCP command launches this script with node', cmd[0] === process.execPath && String(cmd[1]).endsWith('websearchMcp.js'), cmd.join(' '));
    check('manual: webfetch/mcp ask, engine websearch denied', ask.config.permission.webfetch === 'ask' && ask.config.permission.websearch === 'deny' && ask.config.permission['mcp__websearch__websearch'] === 'ask');
    check('file/terminal permissions still ask', ask.config.permission.edit === 'ask' && ask.config.permission.bash === 'ask');

    const open = buildServerConfig({ network: 'allow' });
    check('smart/off: webfetch/mcp allowed, engine websearch still denied', open.config.permission.webfetch === 'allow' && open.config.permission.websearch === 'deny' && open.config.permission['mcp__websearch__websearch'] === 'allow');

    // The engine's built-in `websearch` is permission-denied, so its instructions
    // must name the MCP tool (`mcp__websearch__websearch`) or the model calls bare
    // `websearch` and gets "No tool named … is currently available".
    const server = open.config.mcp?.servers?.websearch;
    check('registers the MCP server under mcp.servers', Boolean(server) && server.type === 'local', JSON.stringify(server || null).slice(0, 120));
    check('MCP server is a plain tool, not Code Mode', server?.codemode === false);
    check('MCP spawn timeout outlives the 8s search', server?.timeout >= 8000, String(server?.timeout));
  } catch (err) {
    console.log(`SKIP  engine runtime config :: ${err.message}`);
  }
}

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
