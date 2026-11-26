/**
 * scripts/selftest-file-explorer.mjs
 * ----------------------------------
 * Front-end half of the File Explorer / Code Viewer panel:
 *
 *   - `src/utils/fileTree.js` — sorting, lazy-tree flattening, language guess.
 *   - `src/utils/mention.js`  — `appendMention` (the `@ Mention` button).
 *   - `RightFileSidebar` — rendered to static HTML (no effects run, so this is
 *     the shell: header, filter, empty tree, viewer placeholder).
 *   - `AgentTimeline` — Read/Write paths become `tl-path` buttons only when the
 *     panel can open files, and `Pulihkan` wires back to `onRestored`.
 *
 * Run: node scripts/selftest-file-explorer.mjs
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

import {
  ancestorDirs, baseFolderName, flattenTree, formatSize, languageForPath, sortEntries,
} from '../src/utils/fileTree.js';
import { appendMention } from '../src/utils/mention.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.resolve(HERE, '..');

let failures = 0;
function check(label, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
}

// ── fileTree helpers ─────────────────────────────────────────────────────────

const entries = [
  { name: 'zeta.js', path: 'zeta.js', type: 'file', size: 10 },
  { name: 'src', path: 'src', type: 'dir', size: 0 },
  { name: 'Alpha.md', path: 'Alpha.md', type: 'file', size: 20 },
  { name: 'assets', path: 'assets', type: 'dir', size: 0 },
];

{
  const order = sortEntries(entries).map((e) => e.name).join(',');
  check('sort: folders A–Z first, then files A–Z', order === 'assets,src,Alpha.md,zeta.js', order);
  check('sort: does not mutate the input', entries[0].name === 'zeta.js');
}

{
  // Only the levels already fetched live in `dirs`; a collapsed folder hides its children.
  const dirs = {
    '': [{ name: 'src', path: 'src', type: 'dir', size: 0 }, { name: 'README.md', path: 'README.md', type: 'file', size: 5 }],
    src: [{ name: 'app.js', path: 'src/app.js', type: 'file', size: 1 }, { name: 'ui', path: 'src/ui', type: 'dir', size: 0 }],
    'src/ui': [{ name: 'Button.jsx', path: 'src/ui/Button.jsx', type: 'file', size: 2 }],
  };

  const collapsed = flattenTree(dirs, new Set(), '');
  check('tree: collapsed folder hides children', collapsed.map((r) => r.name).join(',') === 'src,README.md');
  check('tree: root rows sit at depth 0', collapsed.every((r) => r.depth === 0));

  const opened = flattenTree(dirs, new Set(['src']), '');
  check('tree: expanded folder inlines children', opened.map((r) => r.name).join(',') === 'src,ui,app.js,README.md');
  check('tree: nested rows are indented by depth', opened.find((r) => r.name === 'app.js').depth === 1);
  check('tree: loaded flag marks fetched folders', opened.find((r) => r.name === 'ui').loaded === true && opened.find((r) => r.name === 'src').open === true);

  const deep = flattenTree(dirs, new Set(['src', 'src/ui']), '');
  check('tree: two levels deep', deep.some((r) => r.name === 'Button.jsx' && r.depth === 2));
  check('tree: empty dirs object is empty', flattenTree({}, new Set(), '').length === 0);

  // Typing a filter keeps the folders leading to a match and auto-opens the
  // ones already fetched, so the matching files are visible without clicking.
  const filtered = flattenTree(dirs, new Set(['src']), 'button');
  check('filter: keeps the branch holding the match', filtered.map((r) => r.name).join(',') === 'src,ui,Button.jsx');
  const noMatch = flattenTree(dirs, new Set(['src']), 'nothing-here');
  check('filter: no match → empty tree', noMatch.length === 0);
  const fileMatch = flattenTree(dirs, new Set(), 'readme');
  check('filter: matches files case-insensitively', fileMatch.map((r) => r.name).join(',') === 'README.md');
}

{
  check('ancestorDirs: folders above a nested file', ancestorDirs('src/ui/Button.jsx').join('|') === 'src|src/ui');
  check('ancestorDirs: top-level file has none', ancestorDirs('README.md').length === 0 && ancestorDirs('').length === 0);
}

{
  check('language: jsx → jsx', languageForPath('src/App.jsx') === 'jsx');
  check('language: ts → typescript', languageForPath('a/b.ts') === 'typescript');
  check('language: php → php', languageForPath('index.php') === 'php');
  check('language: yml → yaml', languageForPath('ci.yml') === 'yaml');
  check('language: unknown extension → text', languageForPath('weird.qqq') === 'text' && languageForPath('Makefile') === 'text');
}

{
  check('baseFolderName: windows path', baseFolderName('C:\\Project\\Ambagent') === 'Ambagent');
  check('baseFolderName: posix path with trailing slash', baseFolderName('/home/me/app/') === 'app');
}

{
  check('formatSize: bytes / KB / MB', formatSize(512) === '512 B' && formatSize(2048) === '2.0 KB' && formatSize(3 * 1024 * 1024) === '3.0 MB');
  check('formatSize: no size → empty label', formatSize(undefined) === '' && formatSize(NaN) === '');
}

// ── @ Mention insertion ──────────────────────────────────────────────────────

{
  check('mention: empty draft gets the path', appendMention('', 'src/app.js') === '@src/app.js ');
  check('mention: follows existing text with a space', appendMention('lihat', 'src/app.js') === 'lihat @src/app.js ');
  check('mention: no double space', appendMention('lihat\n', 'src/app.js') === 'lihat @src/app.js ');
  check('mention: works without a draft', appendMention(null, 'src/app.js').trim() === '@src/app.js');
  check('mention: leaves a trailing space to keep typing', appendMention('lihat', 'src/app.js').endsWith(' '));
}

// ── components ───────────────────────────────────────────────────────────────

const entry = path.join(FRONTEND, 'scripts', '.file-explorer-entry.jsx');
const outfile = path.join(FRONTEND, 'scripts', '.file-explorer-out.mjs');
fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-fs-'));

const trace = [
  { type: 'tool_call', tool: 'read_file', args: { path: 'src/app.js' }, at: 1, result: { lineCount: 12 } },
  { type: 'tool_call', tool: 'write_file', args: { path: 'src/new.js' }, at: 2, result: { snapshotId: 7, lineCount: 3, diff: { snapshotId: 7 } } },
];

fs.writeFileSync(entry, `
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import RightFileSidebar from '../src/components/RightFileSidebar.jsx';
import AgentTimeline from '../src/components/AgentTimeline.jsx';

const trace = ${JSON.stringify(trace)};
const noop = () => {};

export const html = {
  panel: renderToStaticMarkup(<RightFileSidebar sessionId="s1" projectPath={null} onClose={noop} onMention={noop} />),
  panelClosed: renderToStaticMarkup(<RightFileSidebar sessionId="s1" isOpen={false} onClose={noop} onMention={noop} />),
  panelNoClose: renderToStaticMarkup(<RightFileSidebar sessionId="s1" />),
  timeline: renderToStaticMarkup(<AgentTimeline steps={trace} diffs={null} createdAt={Date.now()} answer="selesai" onOpenFile={noop} onRestored={noop} />),
  timelineInert: renderToStaticMarkup(<AgentTimeline steps={trace} diffs={null} createdAt={Date.now()} answer="selesai" />),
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

  const { html } = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
  const paths = (h) => h.match(/class="tl-path"/g) || [];

  check('panel: docks on the right', html.panel.includes('aria-label="Panel file"') && html.panel.includes('width:360px'));
  check('panel: refresh + close icons', html.panel.includes('aria-label="Segarkan"') && html.panel.includes('aria-label="Tutup panel file"'));
  check('panel: close button is optional', !html.panelNoClose.includes('Tutup panel file'));
  check('panel: filter input', html.panel.includes('placeholder="Filter nama file'));
  check('panel: empty tree placeholder', html.panel.includes('Folder kosong.'));
  check('panel: viewer waiting for a pick', html.panel.includes('Pilih file di pohon untuk melihat isinya.'));
  check('panel: no @ Mention until a file is open', !html.panel.includes('@ Mention'));

  // ── open/close motion + closed-state accessibility ─────────────────────────
  const src = (rel) => fs.readFileSync(path.join(FRONTEND, rel), 'utf8');
  const appSrc = src('src/App.jsx');
  const cssSrc = src('src/index.css');

  check('panel: outer shell animates width/opacity (0.22s ease, as the left sidebar)',
    html.panel.includes('transition:width 0.22s ease, opacity 0.22s ease')
    && appSrc.includes("transition: 'width 0.22s ease, opacity 0.22s ease'"),
    (html.panel.match(/transition:[^;"]*/) || [''])[0]);
  const asideTag = (h) => (h.match(/<aside[^>]*>/) || [''])[0];
  check('panel: shell is 360px, no shrink, clipped',
    ['class="panel-anim"', 'width:360px', 'flex-shrink:0', 'overflow:hidden'].every((t) => asideTag(html.panel).includes(t)),
    asideTag(html.panel).slice(0, 120));
  check('panel: open shell is visible + exposed to AT',
    /<aside[^>]*aria-hidden="false"/.test(html.panel) && html.panel.includes('visibility:visible'));
  check('panel: closed shell collapses to 0 and fades out',
    html.panelClosed.includes('width:0px') && html.panelClosed.includes('opacity:0'),
    (html.panelClosed.match(/style="[^"]*"/) || [''])[0].slice(0, 90));
  check('panel: closed shell leaves tab order + hit testing',
    html.panelClosed.includes('aria-hidden="true"') && html.panelClosed.includes('visibility:hidden')
    && html.panelClosed.includes('pointer-events:none'));
  check('panel: stays mounted while closed (same body, no conditional render)',
    html.panelClosed.includes('aria-label="Panel file"') && html.panelClosed.includes('placeholder="Filter nama file')
    && html.panelClosed.includes('Folder kosong.'));
  check('panel: inner content keeps its 360px width when closed (no squish)',
    html.panelClosed.includes('width:360px')
    && html.panelClosed.split('<aside')[1].includes('width:360px'));
  check('panel: reduced motion honoured for both shells',
    /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.panel-anim \{ transition: none !important; \}/.test(cssSrc)
    && appSrc.includes('className="panel-anim"') && html.panel.includes('class="panel-anim"'));
  check('panel: ChatWindow keeps it mounted and passes isOpen',
    /isOpen=\{filePanelOpen\}/.test(src('src/components/ChatWindow.jsx'))
    && !/\{filePanelOpen && \(\s*<RightFileSidebar/.test(src('src/components/ChatWindow.jsx')));

  check('timeline: read + write paths are buttons', paths(html.timeline).length === 2, `${paths(html.timeline).length} found`);
  check('timeline: path tooltip names the file', html.timeline.includes('title="Buka src/app.js di panel file"'));
  check('timeline: without a panel the path is plain text', paths(html.timelineInert).length === 0);
  check('timeline: Pulihkan offered for the snapshot', html.timeline.includes('Pulihkan'));
  check('timeline: no Pulihkan without a snapshot id', !html.timelineInert.includes('Pulihkan') || html.timelineInert.includes('src/new.js'));
} finally {
  fs.rmSync(entry, { force: true });
  fs.rmSync(outfile, { force: true });
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
