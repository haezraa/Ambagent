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
// resolve against frontend/node_modules when node imports it below.
const outfile = path.join(FRONTEND, 'scripts', '.timeline-render-out.mjs');

fs.writeFileSync(entry, `
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import AgentTimeline from '../src/components/AgentTimeline.jsx';

export const html = renderToStaticMarkup(
  <AgentTimeline
    steps={${JSON.stringify(steps)}}
    diffs={[]}
    createdAt={new Date(2026, 10, 20, 19, 4).getTime()}
    answer={<div className="markdown-body">Ringkasan akhir</div>}
  />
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
    logLevel: 'warning',
  });

  const { html } = await import(pathToFileURL(outfile).href);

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
} catch (err) {
  check(`render harness failed: ${err.message}`, false);
} finally {
  fs.rmSync(entry, { force: true });
  fs.rmSync(outfile, { force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
