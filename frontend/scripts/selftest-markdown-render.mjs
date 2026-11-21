/**
 * scripts/selftest-markdown-render.mjs
 * ------------------------------------
 * Renders `MessageBubble` to static HTML (esbuild + react-dom/server, no browser
 * and no dev server) and asserts inline code stays inline while fenced blocks
 * stay block:
 *
 *  - react-markdown v9 dropped the `inline` prop, so the old `if (inline)` branch
 *    never fired and every backtick span went through SyntaxHighlighter (a block).
 *  - inline `<code>` must carry `md-code-inline` (padding/border inline box), and
 *    must never be wrapped in the fenced-block renderer.
 *  - paragraphs and table cells keep their text flow (no full-width code box).
 *  - fenced blocks keep `overflow-x: auto`.
 *
 * Run: node scripts/selftest-markdown-render.mjs
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.resolve(HERE, '..');

let failures = 0;
function check(label, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
}

const content = [
  'Ubah `src/auth/middleware.js` lalu panggil `validateToken()` di dalamnya.',
  '',
  '| Berkas | Fungsi |',
  '|---|---|',
  '| `file.js` | `functionName` |',
  '',
  '```js',
  'const a = 1;',
  '```',
  '',
  'Tanpa bahasa:',
  '',
  '```',
  'plain text block',
  '```',
].join('\n');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-markdown-'));
const entry = path.join(FRONTEND, 'scripts', '.markdown-render-entry.jsx');
// The bundle stays inside the frontend tree so its `react`/`react-dom` imports
// resolve against frontend/node_modules when node imports it below.
const outfile = path.join(FRONTEND, 'scripts', '.markdown-render-out.mjs');

fs.writeFileSync(entry, `
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import MessageBubble from '../src/components/MessageBubble.jsx';

export const html = renderToStaticMarkup(
  <MessageBubble message={{ role: 'assistant', content: ${JSON.stringify(content)}, status: 'done' }} />
);
`);

try {
  await esbuild.build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react-dom/server'],
    // react-syntax-highlighter ships CJS and `require('react')`s; the esm output
    // needs a `require` in scope for those calls.
    banner: {
      js: "import { createRequire as __cr } from 'node:module';\nconst require = __cr(import.meta.url);",
    },
    logLevel: 'warning',
  });

  const { html } = await import(pathToFileURL(outfile).href);

  const inlineCount = (html.match(/class="md-code-inline"/g) || []).length;
  check('every inline backtick span is an md-code-inline', inlineCount === 4, `found ${inlineCount}`);
  check('inline code inside a paragraph stays inline', html.includes('<p>Ubah <code class="md-code-inline">src/auth/middleware.js</code>'));
  check('inline code inside a table cell stays inline', html.includes('<td><code class="md-code-inline">file.js</code></td>'));
  check('short inline span keeps its own text', html.includes('<code class="md-code-inline">functionName</code>'));

  // The regression: an inline span used to emit the highlighter wrapper, which
  // stretched the table cell into a full-width block.
  check(
    'table ends right after the inline code (no block wrapper)',
    html.includes('md-code-inline">functionName</code></td></tr></tbody></table>')
  );

  const blockStarts = html.split('font-size:var(--code-font-size').length - 1;
  const firstBlock = html.indexOf('font-size:var(--code-font-size');
  check('fenced blocks render through SyntaxHighlighter', blockStarts === 2, `${blockStarts} blocks`);
  check('fenced block scrolls horizontally', html.includes('overflow-x:auto'));
  check('fenced block keeps its language class', html.includes('class="language-js"') && html.includes('class="language-text"'));
  check('no inline code is emitted after the first block', html.indexOf('md-code-inline') < firstBlock);
  check('fenced block is not marked inline', !html.slice(firstBlock, firstBlock + 400).includes('md-code-inline'));
  check('fenced block keeps its code text', html.includes('>const</span>') && html.includes('plain text block'));
} catch (err) {
  check(`render harness failed: ${err.message}`, false);
} finally {
  fs.rmSync(entry, { force: true });
  fs.rmSync(outfile, { force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
