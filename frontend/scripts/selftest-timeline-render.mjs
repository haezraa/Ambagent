/**
 * scripts/selftest-timeline-render.mjs
 * ------------------------------------
 * Renders `AgentTimeline` to static HTML (esbuild + react-dom/server, no browser
 * and no dev server) and asserts each step kind draws what the spec asks for:
 * rail + dots, Thought, Bash IN/OUT box, Read/Search/List rows, Write/Edit with
 * line counts and a `Pulihkan` button, and the final answer with its timestamp.
 *
 * Run: node scripts/selftest-timeline-render.mjs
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

const diff = {
  filePath: 'src/app.js',
  addedLines: 3,
  removedLines: 1,
  snapshotId: 'snap-1',
  diffLines: [{ type: 'add', content: 'const a = 1;' }],
};

const steps = [
  { type: 'thinking', content: 'perlu lihat folder dulu', at: 1000 },
  { type: 'tool_call', tool: 'list_directory', args: { path: 'src' }, at: 4000 },
  { type: 'tool_result', tool: 'list_directory', result: { path: 'src', count: 4 } },
  { type: 'tool_call', tool: 'run_terminal', args: { command: 'npm test' }, at: 5000 },
  {
    type: 'tool_result',
    tool: 'run_terminal',
    result: { success: true, exitCode: 0, command: 'npm test', stdout: 'a\nb\nc\nd\ne\nf\ng', stderr: '' },
  },
  { type: 'tool_call', tool: 'read_file', args: { path: 'src/app.js' }, at: 6000 },
  { type: 'tool_result', tool: 'read_file', result: { path: 'src/app.js', totalLines: 20, returnedLines: 20 } },
  { type: 'tool_call', tool: 'search_in_files', args: { query: 'useChat' }, at: 7000 },
  { type: 'tool_result', tool: 'search_in_files', result: { query: 'useChat', totalMatches: 7, returned: 7, filesScanned: 30 } },
  { type: 'tool_call', tool: 'write_file', args: { path: 'src/note.txt' }, at: 8000 },
  { type: 'tool_result', tool: 'write_file', result: { path: 'src/note.txt', lineCount: 51, diff: { ...diff, filePath: 'src/note.txt' } } },
  { type: 'tool_call', tool: 'edit_file', args: { path: 'src/app.js' }, at: 9000 },
  { type: 'tool_result', tool: 'edit_file', result: { path: 'src/app.js', added: 3, removed: 1, diff } },
  { type: 'tool_call', tool: 'delete_file', args: { path: 'src/old.txt' }, at: 10000 },
  { type: 'tool_result', tool: 'delete_file', result: { deleted: 'src/old.txt', type: 'file', snapshotId: 'snap-2' } },
  { type: 'thinking', content: 'selesai', at: 11000 },
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-timeline-'));
const entry = path.join(FRONTEND, 'scripts', '.timeline-render-entry.jsx');
// The bundle stays inside the frontend tree so its `react`/`react-dom` imports
// resolve against frontend/node_modules when node requires it below. CJS on
// purpose: `react-syntax-highlighter` (pulled in by MessageBubble) calls
// `require('react')`, which an ESM output cannot honour.
const outfile = path.join(FRONTEND, 'scripts', '.timeline-render-out.cjs');

fs.writeFileSync(entry, `
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import AgentTimeline from '../src/components/AgentTimeline.jsx';
import MessageBubble from '../src/components/MessageBubble.jsx';
import { buildTimeline } from '../src/utils/agentSteps.js';
import { createTurnRecorder, stepsFromMeta } from '../../backend/src/utils/turnTimeline.js';
import { foldUiHistory } from '../../backend/src/db/queries.js';

export const html = renderToStaticMarkup(
  <AgentTimeline
    steps={${JSON.stringify(steps)}}
    diffs={[]}
    createdAt={new Date(2026, 10, 20, 19, 4).getTime()}
    answer={<div className="markdown-body">Ringkasan akhir</div>}
  />
);

// ── Simpan → getUiHistory → render ──────────────────────────────────────────
// The backend recorder turns the very events the SSE stream emits into the
// payload stored on the answer row (messages.meta); stepsFromMeta() replays it
// and the reloaded bubble must draw the same timeline as the live stream, with
// no browser and no database in between.
const clock = { t: 1000 };
const rec = createTurnRecorder({ now: () => clock.t });
rec.observe('thinking', { content: 'perlu lihat folder dulu' });            clock.t += 4000;
rec.observe('tool_call', { tool: 'read_file', args: { path: 'src/app.js' } }); clock.t += 800;
rec.observe('tool_result', { tool: 'read_file', result: { path: 'src/app.js', totalLines: 20, returnedLines: 20 } });
rec.observe('thinking', { content: 'sekarang menulis jawaban' });            clock.t += 2500;
export const replayed = stepsFromMeta(rec.meta());

// The same turn as the live stream saw it: thoughts timed by the gap to the
// next event, tool results attached after the fact.
const liveSteps = [
  { type: 'thinking', content: 'perlu lihat folder dulu', at: 1000 },
  { type: 'tool_call', tool: 'read_file', args: { path: 'src/app.js' }, at: 5000 },
  { type: 'tool_result', tool: 'read_file', result: { path: 'src/app.js', totalLines: 20, returnedLines: 20 } },
  { type: 'thinking', content: 'sekarang menulis jawaban', at: 5800 },
];
const shape = (nodes) => nodes.map((n) => ({ kind: n.kind, label: n.label, seconds: n.seconds ?? null, status: n.status ?? null, tool: n.tool ?? null }));
export const liveNodes = shape(buildTimeline(liveSteps, [], clock.t));
export const replayNodes = shape(buildTimeline(replayed, [], clock.t));

// ── Write / Edit: simpan → getUiHistory → render ────────────────────────────
// The bug: after F5 the Write / Edit row lost its "4 lines" / "Added 3 lines"
// toggle and the code preview under it. The diff now rides on the recorded step
// (and is borrowed from the tool row when meta predates it), so the reloaded row
// must still be an expandable button with the diff lines inside.
const writeDiff = {
  filePath: 'src/note.txt',
  fileName: 'note.txt',
  addedLines: 4,
  removedLines: 0,
  snapshotId: 'snap-w',
  truncated: false,
  diffLines: [
    { type: 'add', content: 'baris satu' },
    { type: 'add', content: 'baris dua' },
    { type: 'add', content: 'baris tiga' },
    { type: 'add', content: 'baris empat' },
  ],
};
const editDiff = {
  filePath: 'src/app.js',
  fileName: 'app.js',
  addedLines: 3,
  removedLines: 0,
  snapshotId: 'snap-e',
  truncated: false,
  diffLines: [
    { type: 'context', content: 'function main() {' },
    { type: 'add', content: 'return dua;' },
    { type: 'add', content: 'return tiga;' },
    { type: 'add', content: 'return empat;' },
  ],
};

const rec2 = createTurnRecorder({ now: () => 1_000 });
rec2.observe('thinking', { content: 'menulis file' });
rec2.observe('tool_call', { tool: 'write_file', args: { path: 'src/note.txt' } });
rec2.observe('tool_result', { tool: 'write_file', result: { success: true, path: 'src/note.txt', lineCount: 4, diff: writeDiff } });
rec2.observe('tool_call', { tool: 'edit_file', args: { path: 'src/app.js' } });
rec2.observe('tool_result', { tool: 'edit_file', result: { success: true, path: 'src/app.js', added: 3, removed: 0, diff: editDiff } });

const dbRows = [
  {
    id: 1, role: 'user', content: 'tulis catatan',
    raw_message: JSON.stringify({ role: 'user', content: 'tulis catatan' }),
    meta: null, created_at: '2026-11-20 19:04:00',
  },
  {
    id: 2, role: 'assistant', content: 'Selesai.',
    raw_message: JSON.stringify({ role: 'assistant', content: 'Selesai.' }),
    meta: JSON.stringify(rec2.meta()), created_at: '2026-11-20 19:04:00',
  },
];
const dbBubble = foldUiHistory(dbRows)[1];

// Closed: the badge is an expandable button, not plain text.
export const writeEditClosed = renderToStaticMarkup(
  <AgentTimeline steps={dbBubble.steps} diffs={dbBubble.diffs ?? []} createdAt={new Date(2026, 10, 20, 19, 4).getTime()} />
);
// Expanded: the harness seam opens every diff row so DiffBody is rendered.
export const writeEditOpen = renderToStaticMarkup(
  <AgentTimeline steps={dbBubble.steps} diffs={dbBubble.diffs ?? []} createdAt={new Date(2026, 10, 20, 19, 4).getTime()} uiPrefs={{ autoExpandDiff: true }} />
);
export const writeEditNodes = shape(buildTimeline(dbBubble.steps, dbBubble.diffs ?? [], 9_999));

export const reloadedHtml = renderToStaticMarkup(
  <MessageBubble
    message={{
      id: 'db-7',
      role: 'assistant',
      content: 'Ringkasan akhir',
      status: 'complete',
      toolTrace: replayed,
      diffs: [],
      createdAt: new Date(2026, 10, 20, 19, 4).getTime(),
    }}
  />
);

// ── Intro prose before the Write: stays above it after F5 ───────────────────
// The bug: the "Baik, saya akan buatkan..." sentence that streamed before the
// Write used to reload as the closing answer (bottom) or as a second bubble.
// Recorded as a text segment it must render once, above the Write card.
const rec3 = createTurnRecorder({ now: () => 2000 });
rec3.observe('text', { content: 'Baik, saya akan buatkan file.' });
rec3.observe('thinking', { content: 'menulis' });
rec3.observe('tool_call', { tool: 'write_file', args: { path: 'src/note.txt' } });
rec3.observe('tool_result', { tool: 'write_file', result: { success: true, path: 'src/note.txt', lineCount: 4, diff: writeDiff } });
const introRows = [
  { id: 1, role: 'user', content: 'buat file', raw_message: JSON.stringify({ role: 'user', content: 'buat file' }), meta: null, created_at: 'x' },
  { id: 2, role: 'assistant', content: 'Baik, saya akan buatkan file.', raw_message: JSON.stringify({ role: 'assistant', content: 'Baik, saya akan buatkan file.', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'write_file', arguments: '{"path":"src/note.txt"}' } }] }), meta: null, created_at: 'x' },
  { id: 3, role: 'tool', content: JSON.stringify({ success: true, path: 'src/note.txt', lineCount: 4, diff: writeDiff }), raw_message: JSON.stringify({ role: 'tool', tool_call_id: 'c1' }), meta: null, created_at: 'x' },
  { id: 4, role: 'assistant', content: 'Selesai.', raw_message: JSON.stringify({ role: 'assistant', content: 'Selesai.' }), meta: JSON.stringify(rec3.meta()), created_at: 'x' },
];
const introBubble = foldUiHistory(introRows)[1];
export const introHtml = renderToStaticMarkup(
  <MessageBubble
    message={{ id: 'db-9', role: 'assistant', content: introBubble.content, status: 'complete', toolTrace: introBubble.steps, diffs: introBubble.diffs ?? [], createdAt: new Date(2026, 10, 20, 19, 4).getTime() }}
  />
);
export const introIdx = { text: introHtml.indexOf('Baik, saya akan buatkan file.'), write: introHtml.indexOf('>Write<') };
`);

try {
  await esbuild.build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react-dom/server'],
    logLevel: 'warning',
  });

  const { createRequire } = await import('node:module');
  const requireFromScripts = createRequire(pathToFileURL(outfile).href);
  const { html, reloadedHtml, liveNodes, replayNodes, replayed, writeEditClosed, writeEditOpen, writeEditNodes, introHtml, introIdx } = requireFromScripts(outfile);

  check('Bash row with command summary', html.includes('Bash') && html.includes('npm test'));
  check('Bash box: IN / OUT labels', html.includes('>IN<') && html.includes('>OUT<'));
  check('Bash output rendered', html.includes('a\nb\nc\nd\ne\nf\ng'));
  check('long output collapses + fades', html.includes('max-height:5.6em') && html.includes('linear-gradient(to bottom, rgba(24,24,27,0)'));
  check('Read row with path', html.includes('>Read<') && html.includes('src/app.js'));
  check('Search row with count badge', html.includes('>Search<') && html.includes('7 hasil'));
  check('List row with count badge', html.includes('>List<') && html.includes('4 item'));
  check('Write row: line count sub-line', html.includes('>Write<') && html.includes('51 lines'));
  check('Edit row: +added -removed', html.includes('>Edit<') && html.includes('+3 -1'));
  check('Delete row with path', html.includes('>Delete<') && html.includes('src/old.txt'));
  check('Pulihkan button present (3 snapshot steps)', (html.match(/title="Pulihkan/g) || []).length === 3);
  check('Thought rows rendered, body collapsed', /Thought for \d+s/.test(html) && !html.includes('perlu lihat folder dulu'));
  check('final answer node + timestamp', html.includes('Ringkasan akhir') && /0?7:04\s?PM/.test(html));
  check('no diff body before expanding', !html.includes('const a = 1;'));

  // Expanded state is internal, so check the toggle affordance exists instead.
  check('diff steps expose a toggle', html.includes('aria-expanded="false"') && html.includes('51 lines'));

  // ── Simpan → getUiHistory → render (the F5 bug) ───────────────────────────
  check('replay: thoughts come back as live `thinking` steps', replayed.length === 3 && replayed[0].type === 'thinking' && replayed[1].type === 'tool_call' && replayed[2].type === 'thinking');
  check('replay: frozen thought durations', replayed[0].durationMs === 4000 && replayed[2].durationMs === 2500, JSON.stringify(replayed.map((s) => s.durationMs ?? null)));
  check('replay: tool step keeps its result', replayed[1].result?.path === 'src/app.js' && replayed[1].tool === 'read_file');
  check('replay: buildTimeline output identical to live', JSON.stringify(liveNodes) === JSON.stringify(replayNodes), JSON.stringify(replayNodes));
  check('reloaded bubble: "Thought for 4s"', /Thought for 4s/.test(reloadedHtml));
  check('reloaded bubble: second thought "for 3s"', /Thought for 3s/.test(reloadedHtml));
  check('reloaded bubble: Read row + path', reloadedHtml.includes('>Read<') && reloadedHtml.includes('src/app.js'));
  check('reloaded bubble: timestamp kept', /0?7:04\s?PM/.test(reloadedHtml));
  check('reloaded bubble: answer text kept', reloadedHtml.includes('Ringkasan akhir'));
  check('reloaded bubble: vertical connector drawn', reloadedHtml.includes('width:1px') && reloadedHtml.includes('border-radius:50%'));

  // ── Intro prose stays above the Write after F5 ────────────────────────────
  check('intro: text node rendered before the Write card', introIdx.text !== -1 && introIdx.write !== -1 && introIdx.text < introIdx.write, JSON.stringify(introIdx));
  check('intro: sentence rendered exactly once (no duplicate at the bottom)', (introHtml.match(/Baik, saya akan buatkan file\./g) || []).length === 1);
  check('intro: closing answer still drawn', introHtml.includes('Selesai.'));

  // ── Write / Edit: badge + diff body after F5 ──────────────────────────────
  check('replay: write node keeps lineCount for the badge', writeEditNodes.some((n) => n.kind === 'write' && n.label === 'Write'));
  check('closed: "4 lines" badge rendered', writeEditClosed.includes('4 lines'));
  check('closed: "Added 3 lines" badge rendered', writeEditClosed.includes('Added 3 lines'));
  check('closed: badge is an expandable button, not plain text', /<button[^>]*aria-expanded="false"[\s\S]{0,900}?4 lines/.test(writeEditClosed));
  check('closed: edit badge is expandable too', /<button[^>]*aria-expanded="false"[\s\S]{0,900}?Added 3 lines/.test(writeEditClosed));
  check('closed: diff body still collapsed', !writeEditClosed.includes('baris satu') && !writeEditClosed.includes('return dua;'));
  check('expanded: write diff lines rendered', writeEditOpen.includes('baris satu') && writeEditOpen.includes('baris empat'));
  check('expanded: edit diff lines rendered', writeEditOpen.includes('return dua;') && writeEditOpen.includes('return empat;'));
  check('expanded: diff row keeps its path', writeEditOpen.includes('src/note.txt') && writeEditOpen.includes('src/app.js'));
  check('expanded: Pulihkan button present (2 snapshots)', (writeEditOpen.match(/title="Pulihkan/g) || []).length === 2);
  check('replay: diff matched onto the Write node, no stray Diff node', writeEditNodes.filter((n) => n.kind === 'diff').length === 0);
} catch (err) {
  check(`render harness failed: ${err.message}`, false);
} finally {
  fs.rmSync(entry, { force: true });
  fs.rmSync(outfile, { force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
