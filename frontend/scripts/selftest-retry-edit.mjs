/**
 * scripts/selftest-retry-edit.mjs
 * -------------------------------
 * Covers the UI half of Retry / Edit:
 *
 *   - `sliceForEdit` / `sliceForRetry` (src/utils/chatEdits.js) — the list
 *     surgery, imported straight up: no DOM, no stream.
 *   - `MessageBubble` — rendered to static HTML via esbuild + react-dom/server,
 *     asserting which actions each bubble kind gets and when they are pinned
 *     visible or disabled.
 *
 * Run: node scripts/selftest-retry-edit.mjs
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

import { sliceForEdit, sliceForRetry } from '../src/utils/chatEdits.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.resolve(HERE, '..');

let failures = 0;
function check(label, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
}

// ── list surgery ─────────────────────────────────────────────────────────────

const convo = [
  { id: 'u1', role: 'user', content: 'halo', images: [{ url: '/a.png' }] },
  { id: 'a1', role: 'assistant', content: 'hai', status: 'complete', dbId: 2 },
  { id: 'u2', role: 'user', content: 'lanjut' },
  { id: 'a2', role: 'assistant', content: 'rate limit', status: 'error', dbId: 4 },
];

{
  const { list, target } = sliceForEdit(convo, 'u1');
  check('edit: trims from the edited message down', list.length === 0 && target.id === 'u1');
}

{
  const { list, target } = sliceForEdit(convo, 'u2');
  check('edit: keeps the turns before it', list.map((m) => m.id).join(',') === 'u1,a1');
  check('edit: resends the edited text and its images', target.content === 'lanjut');
  check('edit: images travel with the message', sliceForEdit(convo, 'u1').target.images.length === 1);
}

{
  const { list, target } = sliceForEdit(convo, 'a1');
  check('edit: assistant bubble is not editable', target === null && list === convo);
}

{
  const { list, prompt } = sliceForRetry(convo, 'a2');
  check('retry: drops the failed answer', list.map((m) => m.id).join(',') === 'u1,a1');
  check('retry: resends the user prompt behind it', prompt.id === 'u2' && prompt.content === 'lanjut');
}

{
  // Retrying an older turn drops the prompt too — it is resent as a new message.
  const { list, prompt } = sliceForRetry(convo, 'a1');
  check('retry older turn: tail removed', list.length === 0);
  check('retry older turn: correct prompt', prompt.id === 'u1');
}

{
  const { list, prompt } = sliceForRetry([{ id: 'a9', role: 'assistant', content: 'x' }], 'a9');
  check('retry: assistant with no user turn above is a no-op', prompt === null && list.length === 1);
  check('retry: unknown id is a no-op', sliceForRetry(convo, 'nope').prompt === null);
}

// ── MessageBubble actions ────────────────────────────────────────────────────

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-retry-'));
const entry = path.join(FRONTEND, 'scripts', '.retry-edit-entry.jsx');
const outfile = path.join(FRONTEND, 'scripts', '.retry-edit-out.mjs');

const cases = {
  user: { id: 'u1', role: 'user', content: 'halo', status: 'complete' },
  userDisabled: { id: 'u2', role: 'user', content: 'halo', status: 'complete' },
  error: { id: 'a1', role: 'assistant', content: 'Rate limit', status: 'error' },
  streaming: { id: 'a2', role: 'assistant', content: 'sebagian', status: 'streaming' },
  done: { id: 'a3', role: 'assistant', content: 'selesai', status: 'complete' },
};

fs.writeFileSync(entry, `
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import MessageBubble from '../src/components/MessageBubble.jsx';

const cases = ${JSON.stringify(cases)};
const noop = () => {};

export const html = {
  user: renderToStaticMarkup(<MessageBubble message={cases.user} onEdit={noop} onRetry={noop} />),
  userDisabled: renderToStaticMarkup(<MessageBubble message={cases.userDisabled} disabled onEdit={noop} onRetry={noop} />),
  userNoHandlers: renderToStaticMarkup(<MessageBubble message={cases.user} />),
  error: renderToStaticMarkup(<MessageBubble message={cases.error} onEdit={noop} onRetry={noop} />),
  streaming: renderToStaticMarkup(<MessageBubble message={cases.streaming} onEdit={noop} onRetry={noop} />),
  done: renderToStaticMarkup(<MessageBubble message={cases.done} onEdit={noop} onRetry={noop} />),
};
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
    banner: { js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" },
    logLevel: 'warning',
  });

  const { html } = await import(pathToFileURL(outfile).href);
  const actionRow = (h) => h.match(/<div class="msg-actions[^"]*"[^>]*>/)?.[0] || '';
  const iconBtn = (h, label) => h.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0] || '';
  const svg = (h, label) => {
    const at = h.indexOf(`aria-label="${label}"`);
    return at < 0 ? '' : h.slice(at, h.indexOf('</button>', at));
  };

  check('user bubble: Edit + Salin icons', !!iconBtn(html.user, 'Edit') && !!iconBtn(html.user, 'Salin'));
  check('user bubble: no retry icon', !html.user.includes('aria-label="Coba lagi"'));
  check('user bubble: labels replaced by icons', !html.user.includes('>Edit<') && !html.user.includes('>Salin<'));
  check('icons are minimal line SVGs', (svg(html.user, 'Edit') + svg(html.user, 'Salin')).match(/<svg[^>]*width="14"[^>]*height="14"/g)?.length === 2
    && svg(html.user, 'Edit').includes('fill="none"') && svg(html.user, 'Edit').includes('stroke-width="1.75"') && svg(html.user, 'Edit').includes('stroke="currentColor"'));
  check('icons carry a tooltip + accessible name', svg(html.user, 'Salin').length > 0 && iconBtn(html.user, 'Salin').includes('title="Salin"'));
  check('icons are hidden from screen readers', svg(html.user, 'Edit').includes('aria-hidden="true"'));
  check('user bubble: actions revealed on hover (ghost row + wrapper class)', html.user.includes('class="message-appear msg-wrap"') && actionRow(html.user).length > 0);
  check('user bubble: Edit disabled while streaming', iconBtn(html.userDisabled, 'Edit').includes('disabled=""'));
  check('user bubble: copy still works while streaming', !iconBtn(html.userDisabled, 'Salin').includes('disabled'));
  check('user bubble: renders without handlers', !!iconBtn(html.userNoHandlers, 'Edit'));

  check('error: Coba lagi + Salin icons', !!iconBtn(html.error, 'Coba lagi') && !!iconBtn(html.error, 'Salin'));
  check('error: action row pinned visible', actionRow(html.error).includes('msg-actions-pinned'));
  check('error: retry enabled (stream is over)', !iconBtn(html.error, 'Coba lagi').includes('disabled=""'));
  check('streaming: retry present but disabled', iconBtn(html.streaming, 'Coba lagi').includes('disabled=""'));
  check('streaming: row stays hover-only (pinned is for errors)', !actionRow(html.streaming).includes('msg-actions-pinned'));
  check('completed answer: row unpinned but present', !actionRow(html.done).includes('msg-actions-pinned') && !!iconBtn(html.done, 'Coba lagi'));
  check('user rows push the row right', actionRow(html.user).includes('msg-actions-end') && !actionRow(html.done).includes('msg-actions-end'));
  check('error text still takes the danger colour', html.error.includes('--danger'));

  // The original bug: an inline opacity outranks the stylesheet, so the row
  // could never be revealed. Visibility has to be CSS-only.
  const rows = [html.user, html.error, html.streaming, html.done].map(actionRow);
  check('action row carries no inline opacity', rows.every((r) => r && !/opacity/.test(r)), rows.find((r) => /opacity/.test(r)) || '');

  const css = fs.readFileSync(path.join(FRONTEND, 'src', 'index.css'), 'utf8');
  check('css: rows hidden at rest and click-through', /\.msg-actions\s*\{[^}]*opacity:\s*0\s*;[^}]*pointer-events:\s*none/.test(css));
  check('css: hover and pinned reveal the icons', /\.msg-wrap:hover \.msg-actions,[\s\S]{0,140}?\.msg-actions-pinned\s*\{\s*opacity:\s*1;\s*pointer-events:\s*auto/.test(css));
  check('css: hovered icon gets a soft ghost background', /\.msg-actions button:hover:not\(:disabled\)\s*\{[^}]*background:\s*rgba\(255, 255, 255, 0\.08\)/.test(css));
  check('css: no rule hides the row outright', !/\.msg-actions[^{]*\{[^}]*display:\s*none/.test(css));
} catch (err) {
  check(`render harness failed: ${err.message}`, false);
} finally {
  fs.rmSync(entry, { force: true });
  fs.rmSync(outfile, { force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
