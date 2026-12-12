/**
 * src/utils/webTools.js
 * ---------------------
 * Dependency-free web helpers shared by the native engine's `webfetch` /
 * `websearch` tools and by the stdio MCP server in `src/mcp/websearchMcp.js`:
 * HTML → text, result parsing for Bing / Yahoo / DuckDuckGo, the search request
 * and a capped fetch.
 *
 * No API key is involved. Search tries Bing, then Yahoo, then DuckDuckGo's
 * no-JavaScript `html` endpoint and finally its `lite` endpoint — one blocked or
 * restyled provider must not take search down with it, which is exactly what
 * happened when DuckDuckGo alone answered `fetch failed` on a real machine.
 */

const USER_AGENT = 'Mozilla/5.0 (compatible; Ambagent/1.0)';
// Bing and Yahoo answer 403 / a consent wall to unknown clients, so those two
// hops present a normal desktop browser instead.
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BROWSER_HEADERS = {
  'user-agent'     : BROWSER_UA,
  accept           : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9',
};
// Search has to stay well under a minute-scale request timeout: a slow provider
// must fail fast so the model can answer from what it has. The budget is shared
// by every source, so four dead hops cannot add up to a stall.
const SEARCH_TIMEOUT_MS = 14_000;
const SEARCH_HOP_TIMEOUT_MS = 7_000;
const FETCH_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const MAX_RESULTS = 5;
// Ceiling for the text a web tool hands back to the model (~900 tokens). Bigger
// pages blow the provider's tokens-per-minute budget before the model can use
// them, so both engines trim to this.
export const MAX_TOOL_CHARS = 3_500;

/** Cut `text` to `max` characters, marking the cut so the model knows it is partial. */
export function clampToolText(text, max = MAX_TOOL_CHARS) {
  const value = String(text ?? '');
  if (value.length <= max) return value;
  return `${value.slice(0, max)}\n… (dipotong: ${value.length - max} karakter lagi)`;
}

// ── HTML helpers ─────────────────────────────────────────────────────────────

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'",
  ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘',
  ldquo: '“', rdquo: '”', middot: '·', copy: '©', reg: '®', trade: '™',
};

/** Decode the handful of entities that show up in search snippets and pages. */
export function decodeEntities(text) {
  return String(text).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, name) => {
    const key = name.toLowerCase();
    if (ENTITIES[key] != null) return ENTITIES[key];
    if (key.startsWith('#x')) {
      const code = parseInt(key.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (key.startsWith('#')) {
      const code = parseInt(key.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return match;
  });
}

/** Strip tags/comments/scripts down to readable plain text. */
export function htmlToText(html) {
  return decodeEntities(
    String(html)
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/(p|div|li|tr|h[1-6]|section|article|header|footer|br)\s*>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\f\r]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

/** Unwrap DuckDuckGo's `/l/?uddg=…` click tracker back to the real target URL. */
function resolveResultUrl(href) {
  const raw = decodeEntities(href || '');
  if (!raw) return '';
  const absolute = raw.startsWith('//') ? `https:${raw}` : raw;
  try {
    const parsed = new URL(absolute, 'https://duckduckgo.com');
    const target = parsed.searchParams.get('uddg');
    if (target) return target;
    if (/duckduckgo\.com$/i.test(parsed.hostname) && parsed.pathname.startsWith('/l/')) {
      return parsed.searchParams.get('u') || '';
    }
    return parsed.toString();
  } catch {
    return raw;
  }
}

/**
 * Parse the no-JavaScript DuckDuckGo result page (`better` and `lite` layouts).
 *
 * @returns {Array<{title: string, url: string, snippet: string}>}
 */
export function parseDuckDuckGoHtml(html, { maxResults = MAX_RESULTS } = {}) {
  const source = String(html || '');
  const anchors = [...source.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
  const results = [];

  for (let i = 0; i < anchors.length && results.length < maxResults; i++) {
    const [full, attrs, inner] = anchors[i];
    const className = (attrs.match(/class\s*=\s*"([^"]*)"/i) || [])[1] || '';
    if (!/\bresult__a\b/.test(className)) continue;

    const href = (attrs.match(/href\s*=\s*"([^"]*)"/i) || [])[1] || '';
    const url = resolveResultUrl(href);
    const title = htmlToText(inner).replace(/\s+/g, ' ').trim();
    if (!url || !/^https?:\/\//i.test(url) || !title) continue;
    // Sponsored slots reuse `result__a` and point back at DuckDuckGo itself.
    if (/(^|\.)duckduckgo\.com$/i.test((() => { try { return new URL(url).hostname; } catch { return ''; } })())) continue;

    // The snippet sits between this anchor and the next *result* anchor — the
    // snippet anchor itself is in between and must not bound the window.
    const nextResult = anchors.slice(i + 1).find((a) => /\bresult__a\b/.test(a[1]));
    const from = anchors[i].index + full.length;
    const to = nextResult?.index ?? source.length;
    const window = source.slice(from, to);
    const snippetMatch = window.match(
      /class\s*=\s*"[^"]*\bresult__snippet\b[^"]*"[^>]*>([\s\S]*?)<\/a>/i,
    );
    const snippet = snippetMatch ? htmlToText(snippetMatch[1]).replace(/\s+/g, ' ').trim() : '';

    results.push({ title, url, snippet });
  }

  return results;
}

/** Host of a URL, or '' when it does not parse. */
function hostOf(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

/**
 * Unwrap Yahoo's click tracker: `…/RU=https%3a%2f%2freal.example%2f/RK=…`.
 * Any other URL is returned untouched.
 */
function unwrapYahooUrl(url) {
  const match = /[/?&]RU=([^/]+)/.exec(url);
  if (!match) return url;
  try { return decodeURIComponent(match[1]); } catch { return url; }
}

/**
 * Bing and Yahoo both put each organic title in an `<h2>`/`<h3>` anchor, which
 * survives their frequent class-name churn better than a block-level selector.
 * Sponsored slots point back at the search engine's own click tracker.
 */
function parseTitleAnchors(html, { maxResults = MAX_RESULTS, unwrap = (u) => u, adHosts = [] } = {}) {
  const source = String(html || '');
  const anchors = [...source.matchAll(/<h[23]\b[^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
  const results = [];

  for (let i = 0; i < anchors.length && results.length < maxResults; i++) {
    const [full, attrs, inner] = anchors[i];
    const href = (attrs.match(/href\s*=\s*"([^"]*)"/i) || [])[1] || '';
    const url = unwrap(decodeEntities(href));
    if (!/^https?:\/\//i.test(url)) continue;
    if (adHosts.some((host) => hostOf(url) === host || hostOf(url).endsWith(`.${host}`))) continue;
    if (/(?:^|\/)aclick|bing\.com\/aclk/i.test(url)) continue;

    const title = htmlToText(inner).replace(/\s+/g, ' ').trim();
    if (!title) continue;

    const to = anchors[i + 1]?.index ?? source.length;
    const window = source.slice(anchors[i].index + full.length, to);
    const para = window.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)
      || window.match(/class\s*=\s*"[^"]*\b(?:b_caption|b_lineclamp\d*|compText|aAbs|snippet)\b[^"]*"[^>]*>([\s\S]*?)<\/(?:p|div)>/i);
    const snippet = para ? htmlToText(para[1]).replace(/\s+/g, ' ').trim().slice(0, 300) : '';

    results.push({ title, url, snippet });
  }

  return results;
}

/**
 * Bing routes every organic link through `https://www.bing.com/ck/a?…&u=a1<b64>`.
 * The real target is the base64url payload after the `a1` prefix; without
 * decoding it, every result looks like a bing.com ad and gets dropped.
 */
function unwrapBingUrl(url) {
  let target = '';
  try { target = new URL(url).searchParams.get('u') || ''; } catch { return url; }
  if (!target) return url;
  const b64 = target.startsWith('a1') ? target.slice(2) : target;
  try {
    const decoded = Buffer.from(b64.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    return /^https?:\/\//i.test(decoded) ? decoded : url;
  } catch {
    return url;
  }
}

/** Parse a Bing organic result page (click-tracker URLs unwrapped). */
export function parseBingHtml(html, { maxResults = MAX_RESULTS } = {}) {
  // Organic results sit in `<li class="b_algo">`; sponsored ones in `b_ad`
  // siblings, whose links unwrap to the advertiser and look identical otherwise.
  // Verified against a live page: adding `cc`/`setlang`/`count` makes Bing answer
  // with unrelated results, so the caller requests the bare `?q=` URL.
  const organic = [...String(html || '').matchAll(/<li class="b_algo[\s\S]*?(?=<li class="b_(?:algo|ad)|<\/ol>|$)/g)]
    .map((match) => match[0])
    .join('\n');
  return parseTitleAnchors(organic, { maxResults, unwrap: unwrapBingUrl });
}

/** Parse a Yahoo organic result page (click-tracker URLs unwrapped). */
export function parseYahooHtml(html, { maxResults = MAX_RESULTS } = {}) {
  const results = parseTitleAnchors(html, { maxResults: maxResults * 2, unwrap: unwrapYahooUrl, adHosts: ['yahoo.com'] });
  const seen = new Set();
  return results
    .filter((result) => {
      if (seen.has(result.url)) return false;
      seen.add(result.url);
      return true;
    })
    .slice(0, maxResults);
}

// ── Network helpers ──────────────────────────────────────────────────────────

/**
 * Loopback / private / link-local targets. `webfetch` refuses them so the tool
 * cannot be pointed at the user's own machine or LAN by a model or a page.
 */
export function isPrivateHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host === '::1' || host === '::' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
    return true;
  }
  if (host.startsWith('::ffff:')) return isPrivateHost(host.slice(7));
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!v4) return false;
  const [a, b] = [Number(v4[1]), Number(v4[2])];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/** Reject anything that is not an absolute http(s) URL. */
export function parseHttpUrl(raw) {
  try {
    const url = new URL(String(raw || '').trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { error: `Only http/https URLs are supported (got "${url.protocol}").` };
    }
    return { url };
  } catch {
    return { error: `Invalid URL: "${String(raw || '').slice(0, 200)}".` };
  }
}

async function readCapped(response, maxBytes) {
  if (!response.body) return { text: await response.text(), truncated: false };
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received >= maxBytes) {
      chunks.push(value.subarray(0, Math.max(0, value.byteLength - (received - maxBytes))));
      truncated = true;
      try { await reader.cancel(); } catch { /* already closed */ }
      break;
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  return { text: new TextDecoder('utf-8', { fatal: false }).decode(merged), truncated };
}

/**
 * Fetch one URL and return readable text.
 *
 * @returns {{ ok: true, url, finalUrl, status, contentType, text, truncated }
 *          | { ok: false, url, error }}
 */
export async function fetchUrl(rawUrl, { timeoutMs = FETCH_TIMEOUT_MS, maxBytes = DEFAULT_MAX_BYTES } = {}) {
  const parsed = parseHttpUrl(rawUrl);
  if (parsed.error) return { ok: false, url: String(rawUrl || ''), error: parsed.error };
  if (isPrivateHost(parsed.url.hostname)) {
    return {
      ok: false,
      url: parsed.url.toString(),
      error: `Refusing to fetch a private/loopback host (${parsed.url.hostname}).`,
    };
  }

  let response;
  try {
    response = await fetch(parsed.url, {
      redirect: 'follow',
      signal  : AbortSignal.timeout(timeoutMs),
      headers : {
        'user-agent': USER_AGENT,
        accept      : 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.8',
      },
    });
  } catch (err) {
    const reason = err?.name === 'TimeoutError' ? `timed out after ${timeoutMs}ms` : (err?.message || String(err));
    return { ok: false, url: parsed.url.toString(), error: `Network error: ${reason}.` };
  }

  const contentType = response.headers.get('content-type') || '';
  if (!response.ok) {
    return { ok: false, url: parsed.url.toString(), error: `HTTP ${response.status} ${response.statusText || ''}`.trim() };
  }

  let text = '';
  let truncated = false;
  try {
    ({ text, truncated } = await readCapped(response, maxBytes));
  } catch (err) {
    return { ok: false, url: parsed.url.toString(), error: `Failed to read the response body: ${err.message}` };
  }

  const isHtml = /html|xml/i.test(contentType) || /^\s*<(?:!doctype|html)/i.test(text);
  return {
    ok         : true,
    url        : parsed.url.toString(),
    finalUrl   : response.url || parsed.url.toString(),
    status     : response.status,
    contentType: contentType.split(';')[0].trim(),
    text       : isHtml ? htmlToText(text) : text.trim(),
    truncated,
  };
}

/** One-line network failure text, with the socket error code the user asked for. */
function describeNetError(err, timeoutMs) {
  if (err?.name === 'TimeoutError') return `timed out after ${timeoutMs}ms`;
  const cause = err?.cause?.code || err?.cause?.message;
  const base = err?.message || String(err);
  if (!cause) return base;
  return base.includes(String(cause)) ? base : `${base} (${cause})`;
}

/**
 * Search the public web without an API key: Bing → Yahoo → DuckDuckGo html →
 * DuckDuckGo lite. The first source that yields results wins, so one provider
 * blocking or restyling its page no longer means "search is broken".
 *
 * @returns {{ ok: true, query, results, source, truncated } | { ok: false, query, error }}
 */
export async function searchWeb(query, { maxResults = MAX_RESULTS, timeoutMs = SEARCH_TIMEOUT_MS } = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, query: q, error: 'query is required (non-empty string).' };
  const limit = Math.min(Math.max(Number(maxResults) || MAX_RESULTS, 1), MAX_RESULTS);
  const encoded = encodeURIComponent(q);

  const attempts = [
    {
      source: 'bing',
      url   : `https://www.bing.com/search?q=${encoded}`,
      init  : { headers: BROWSER_HEADERS },
      parse : parseBingHtml,
    },
    {
      source: 'yahoo',
      url   : `https://search.yahoo.com/search?p=${encoded}&n=${limit}`,
      init  : { headers: BROWSER_HEADERS },
      parse : parseYahooHtml,
    },
    {
      source: 'duckduckgo-html',
      url   : 'https://html.duckduckgo.com/html/',
      init  : {
        method : 'POST',
        body   : new URLSearchParams({ q, kl: 'wt-wt' }).toString(),
        headers: { 'user-agent': USER_AGENT, 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html' },
      },
      parse: parseDuckDuckGoHtml,
    },
    {
      source: 'duckduckgo-lite',
      url   : `https://lite.duckduckgo.com/lite/?q=${encoded}`,
      init  : { headers: { 'user-agent': USER_AGENT, accept: 'text/html' } },
      parse : parseDuckDuckGoHtml,
    },
  ];

  const deadline = Date.now() + timeoutMs;
  const failures = [];
  for (const attempt of attempts) {
    const hopMs = Math.max(1_500, Math.min(SEARCH_HOP_TIMEOUT_MS, deadline - Date.now()));
    if (hopMs <= 1_500 && failures.length > 0) break;
    let response;
    try {
      response = await fetch(attempt.url, { ...attempt.init, signal: AbortSignal.timeout(hopMs) });
    } catch (err) {
      failures.push(`${attempt.source}: ${describeNetError(err, hopMs)}`);
      continue;
    }
    if (!response.ok) {
      failures.push(`${attempt.source}: HTTP ${response.status} ${response.statusText || ''}`.trim());
      continue;
    }
    let html;
    try {
      ({ text: html } = await readCapped(response, 512 * 1024));
    } catch (err) {
      failures.push(`${attempt.source}: failed to read the response: ${err.message}`);
      continue;
    }
    const results = attempt.parse(html, { maxResults: limit });
    if (results.length > 0) {
      return { ok: true, query: q, results, source: attempt.source, truncated: false };
    }
    failures.push(`${attempt.source}: the result page contained no parseable results`);
  }

  return { ok: false, query: q, error: `Web search failed: ${failures.join('; ') || 'no source could be reached'}.` };
}

/** One search result block as the plain text both engines hand to the model. */
export function formatSearchResults({ query, results, source }) {
  const lines = [`Search results for "${query}" (${source}):`, ''];
  results.forEach((result, index) => {
    lines.push(`${index + 1}. ${result.title}`);
    lines.push(`   ${result.url}`);
    if (result.snippet) lines.push(`   ${result.snippet}`);
    lines.push('');
  });
  return lines.join('\n').trim();
}
