/**
 * scripts/selftest-agent-steps.mjs
 * --------------------------------
 * Checks the pure step-folding behind the vertical agent timeline: the same
 * turn must produce the same nodes whether it arrives as live SSE steps or as a
 * reloaded history message.
 *
 * Run: node scripts/selftest-agent-steps.mjs
 */

import { buildTimeline, normalizeToolName } from '../src/utils/agentSteps.js';

let failures = 0;
function check(label, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
}

// ── Live SSE shape: separate call/result steps, timestamped ──────────────────
{
  const trace = [
    { type: 'thinking', content: 'lihat dulu isi folder', at: 1000 },
    { type: 'tool_call', tool: 'list_directory', args: { path: 'src' }, at: 3000 },
    { type: 'tool_result', tool: 'list_directory', result: { path: 'src', count: 4 } },
    { type: 'tool_call', tool: 'run_terminal', args: { command: 'npm test' }, at: 5000 },
    { type: 'tool_result', tool: 'run_terminal', result: { success: true, exitCode: 0, command: 'npm test', stdout: 'ok', stderr: '' } },
    { type: 'tool_call', tool: 'write_file', args: { path: 'src/a.js' }, at: 7000 },
    { type: 'tool_result', tool: 'write_file', result: { path: 'src/a.js', lineCount: 51, diff: { filePath: 'src/a.js', addedLines: 51, snapshotId: 'snap-1', diffLines: [{ type: 'add', content: 'x' }] } } },
  ];

  const nodes = buildTimeline(trace, [], null);
  check('live: one node per step + thought', nodes.length === 4, `${nodes.length} nodes`);
  check('live: thought labelled with duration', nodes[0].kind === 'thought' && nodes[0].seconds === 2, `seconds=${nodes[0].seconds}`);
  check('live: list node keeps count', nodes[1].kind === 'list' && nodes[1].view.count === 4);
  check('live: bash node maps command + output', nodes[2].kind === 'bash'
    && nodes[2].view.input === 'npm test' && nodes[2].view.output === 'ok');
  check('live: write node keeps lineCount + snapshot', nodes[3].kind === 'write'
    && nodes[3].view.lineCount === 51 && nodes[3].view.snapshotId === 'snap-1');
  check('live: finished steps are done', nodes.slice(1).every((n) => n.status === 'done'));
}

{
  // Replayed from MySQL: the timeline of a reloaded turn. Thought blocks arrive
  // with their duration already frozen, and each tool call already carries its
  // compacted result — the same node list the live stream produced.
  const trace = [
    { type: 'thinking', content: 'lihat dulu isi folder', durationMs: 2000 },
    { type: 'tool_call', tool: 'list_directory', args: { path: 'src' }, result: { path: 'src', count: 4 } },
    { type: 'thinking', content: 'sekarang menulis', durationMs: 13_400 },
  ];

  const nodes = buildTimeline(trace, [], 99_999);
  check('replay: one node per recorded step', nodes.length === 3, `${nodes.length} nodes`);
  check('replay: thought uses the frozen durationMs, not `now`', nodes[0].kind === 'thought' && nodes[0].seconds === 2, `seconds=${nodes[0].seconds}`);
  check('replay: last thought not stretched to the render clock', nodes[2].seconds === 13, `seconds=${nodes[2].seconds}`);
  check('replay: tool call renders done with its result', nodes[1].kind === 'list' && nodes[1].status === 'done' && nodes[1].view.count === 4);

  // A zero-duration thought must stay bare "Thought" — exactly what live shows.
  const bare = buildTimeline([{ type: 'thinking', content: 'x', durationMs: 0 }], [], Date.now());
  check('replay: zero duration → no "for Xs"', bare[0].seconds === undefined);
}

{
  // An engine reports the resolved absolute path in `args` while the diff keeps
  // the workspace-relative one: an exact-match-only lookup stranded the diff in
  // its own node and left the Write row with no code to fold out.
  const diff = { filePath: 'note.txt', fileName: 'note.txt', addedLines: 2, removedLines: 0, diffLines: [{ type: 'add', content: 'isi' }] };
  const trace = [
    { type: 'tool_call', tool: 'write_file', args: { path: 'C:/ws/proj/note.txt' }, at: 1000 },
    { type: 'tool_result', tool: 'write_file', result: { path: 'note.txt', lineCount: 2, diff } },
  ];
  const nodes = buildTimeline(trace, [diff], 5000);
  check('abs path: diff attached to the write node', nodes.length === 1 && nodes[0].kind === 'write' && nodes[0].diff?.filePath === 'note.txt');
  check('abs path: no stray Diff node', nodes.filter((n) => n.kind === 'diff').length === 0);
  check('abs path: badge data present', nodes[0].view.lineCount === 2);
}

// ── Reload shape: one call step carrying its compacted result ────────────────
{
  const trace = [
    { type: 'tool_call', tool: 'run_terminal', args: { command: 'ls' }, result: { success: true, command: 'ls', stdout: 'a.js\n' } },
    { type: 'tool_call', tool: 'edit_file', args: { path: 'b.js' }, result: { path: 'b.js', added: 3, removed: 1, snapshotId: 'snap-2' } },
    { type: 'tool_call', tool: 'delete_file', args: { path: 'old.txt' }, result: { deleted: 'old.txt', snapshotId: 'snap-3' } },
  ];
  const diffs = [{ filePath: 'b.js', addedLines: 3, removedLines: 1, snapshotId: 'snap-2', diffLines: [{ type: 'add', content: 'x' }] }];

  const nodes = buildTimeline(trace, diffs, null);
  check('reload: bash output restored', nodes[0].view.output === 'a.js\n' && nodes[0].status === 'done');
  check('reload: edit summary + snapshot restored', nodes[1].view.added === 3 && nodes[1].view.removed === 1 && nodes[1].view.snapshotId === 'snap-2');
  check('reload: diff matched to the edit node', nodes[1].view.diff?.filePath === 'b.js');
  check('reload: no stray diff node left', nodes.length === 3, `${nodes.length} nodes`);
  check('reload: delete keeps snapshot', nodes[2].view.snapshotId === 'snap-3');
}

// ── Failure, unmapped engine names and orphans ───────────────────────────────
{
  const trace = [
    { type: 'tool_call', tool: 'shell', args: { command: 'exit 1' }, result: { error: 'boom' } },
    { type: 'tool_call', tool: 'weird_tool', args: {}, result: { output: 'x' } },
    { type: 'tool_result', tool: 'run_terminal', result: { stdout: 'no call for me' } },
    { type: 'tool_call', tool: 'write_file', args: { path: 'c.js' }, at: 100 },
  ];
  const nodes = buildTimeline(trace, [{ filePath: 'c.js', diffLines: [{ type: 'add', content: 'y' }] }], 200);

  check('error: node flagged, not "done"', nodes[0].status === 'error' && nodes[0].view.error === 'boom');
  check('error: `shell` maps to Bash', nodes[0].kind === 'bash' && nodes[0].label === 'Bash');
  check('unknown tool: kept generic', nodes[1].kind === 'tool' && nodes[1].view.output === 'x');
  check('orphan result: ignored, no phantom node', nodes.length === 3, `${nodes.length} nodes`);
  check('unfinished call: still "running", diff already matched', nodes[2].status === 'running' && nodes[2].view.diff?.filePath === 'c.js');
}

// ── Web tools: MCP id collapses, url/query reach the view ────────────────────
{
  const trace = [
    { type: 'tool_call', tool: 'websearch', args: { query: 'prisma migrate deploy' }, at: 1000 },
    { type: 'tool_result', tool: 'websearch', result: { query: 'prisma migrate deploy', count: 3, results: [{ title: 'T', url: 'https://a.test' }] } },
    { type: 'tool_call', tool: 'mcp__websearch__websearch', args: { query: 'express 5 error handling' }, at: 3000 },
    { type: 'tool_result', tool: 'mcp__websearch__websearch', result: { query: 'express 5 error handling', count: 2 } },
    // What the engine really emits (a live row in MySQL): `<server>_<tool>`.
    { type: 'tool_call', tool: 'websearch_websearch', args: { query: 'node fetch timeout' }, at: 4000 },
    { type: 'tool_result', tool: 'websearch_websearch', result: { query: 'node fetch timeout', count: 1 } },
    { type: 'tool_call', tool: 'webfetch', args: { url: 'https://nodejs.org/api/fetch.html' }, at: 5000 },
    { type: 'tool_result', tool: 'webfetch', result: { url: 'https://nodejs.org/api/fetch.html', status: 200, output: 'body' } },
    { type: 'tool_call', tool: 'webfetch', args: { url: 'http://127.0.0.1:3000/' }, at: 7000 },
    { type: 'tool_result', tool: 'webfetch', error: 'Refusing a private/loopback target (127.0.0.1).' },
  ];

  const nodes = buildTimeline(trace, [], null);
  check('web: five nodes', nodes.length === 5, `${nodes.length} nodes`);
  check('web: search labelled "Search web"', nodes[0].kind === 'websearch' && nodes[0].label === 'Search web', nodes[0].label);
  check('web: search keeps the query', nodes[0].view.query === 'prisma migrate deploy', nodes[0].view.query);
  check('web: search keeps the hit count', nodes[0].view.count === 3);
  check('web: mcp id collapses to websearch', nodes[1].tool === 'websearch' && nodes[1].kind === 'websearch', nodes[1].tool);
  check('web: mcp id never printed raw', !String(nodes[1].label).includes('mcp__'));
  check('web: mcp result lands on its node', nodes[1].status === 'done', nodes[1].status);
  check('web: mcp result keeps the hit count', nodes[1].view.count === 2, String(nodes[1].view.count));
  check('web: engine trace id collapses to websearch', nodes[2].tool === 'websearch' && nodes[2].kind === 'websearch', nodes[2].tool);
  check('web: engine trace id never printed raw', !String(nodes[2].label).includes('websearch_websearch'), nodes[2].label);
  check('web: engine trace id keeps the query', nodes[2].view.query === 'node fetch timeout', nodes[2].view.query);
  check('web: engine trace id result lands on its node', nodes[2].status === 'done', nodes[2].status);
  check('web: fetch labelled "Fetch"', nodes[3].kind === 'fetch' && nodes[3].label === 'Fetch');
  check('web: fetch keeps the url', nodes[3].view.url === 'https://nodejs.org/api/fetch.html', nodes[3].view.url);
  check('web: fetch keeps the status', nodes[3].view.status === 200);
  check('web: blocked fetch is an error node', nodes[4].status === 'error' && /private\/loopback/.test(nodes[4].view.error || ''));
  check('web: normalizeToolName folds both ids', normalizeToolName('websearch_websearch') === 'websearch' && normalizeToolName('mcp__websearch__websearch') === 'websearch');
  check('web: normalizeToolName keeps native names', normalizeToolName('read_file') === 'read_file' && normalizeToolName('webfetch') === 'webfetch');
}

// ── Leftover diffs are never dropped ─────────────────────────────────────────
{
  const nodes = buildTimeline([], [{ filePath: 'z.js', diffLines: [{ type: 'add', content: 'z' }] }], null);
  check('leftover diff gets its own node', nodes.length === 1 && nodes[0].kind === 'diff');
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
