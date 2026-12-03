/**
 * scripts/selftest-timeline-history.mjs
 * -------------------------------------
 * Checks the pieces the agent timeline depends on when a page reload rebuilds
 * the turn from MySQL:
 *
 *   - `compactToolResult` (src/utils/toolSummary.js) — trims a live tool result
 *     down to what the UI shows, without shipping file contents.
 *   - `createTurnRecorder` / `stepsFromMeta` (src/utils/turnTimeline.js) — the
 *     events the SSE stream emits are folded into the `messages.meta` payload
 *     and replayed as the steps the frontend renders, thought blocks included.
 *   - `foldUiHistory` (src/db/queries.js) — folds stored `messages` rows back
 *     into bubbles, replaying `meta` when present and falling back to the
 *     legacy tool-call pairing for rows written before the column existed.
 *
 * No database is touched: `getPool()` is lazy, so importing the query module is
 * side-effect free and the fold is fed synthetic rows shaped like real ones.
 *
 * Run: node scripts/selftest-timeline-history.mjs
 */

import { compactToolResult } from '../src/utils/toolSummary.js';
import { foldUiHistory, filterErrorRows } from '../src/db/queries.js';
import { createTurnRecorder, stepsFromMeta, capDiff, MAX_DIFF_CHARS } from '../src/utils/turnTimeline.js';

let failures = 0;
function check(label, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
}

const row = (id, role, content, raw, meta = null) => ({
  id,
  role,
  content,
  raw_message: JSON.stringify(raw ?? { role, content }),
  meta,
  created_at: '2026-11-20 17:04:48',
});

// ── compactToolResult ────────────────────────────────────────────────────────

{
  const long = 'x'.repeat(5000);
  const out = compactToolResult('run_terminal', {
    success: true, exitCode: 0, command: 'npm test', cwd: 'C:/p', stdout: long, stderr: '',
  });
  check('bash: keeps command + stdout', out.command === 'npm test' && out.stdout.length < long.length);
  check('bash: long stdout clipped with marker', out.stdout.endsWith('… (dipotong)'), `${out.stdout.length} chars`);
  check('bash: drops cwd', !('cwd' in out));
  check('bash: opencode `output` blob kept', compactToolResult('run_terminal', { output: 'hi' }).output === 'hi');
}

{
  const out = compactToolResult('read_file', { path: 'a.js', totalLines: 900, returnedLines: 500, content: 'line\n'.repeat(500) });
  check('read: keeps counts', out.path === 'a.js' && out.totalLines === 900 && out.returnedLines === 500);
  check('read: drops file content', !('content' in out));
}

{
  const out = compactToolResult('write_file', { path: 'a.js', lineCount: 51, bytesWritten: 1200, diff: { addedLines: 51, removedLines: 0, snapshotId: 'snap-1' } });
  check('write: lineCount + snapshotId from diff', out.lineCount === 51 && out.snapshotId === 'snap-1');
  check('write: drops diffLines', !('diff' in out));
}

{
  const out = compactToolResult('edit_file', { path: 'a.js', totalLines: 42, diff: { addedLines: 3, removedLines: 1, snapshotId: 'snap-2' } });
  check('edit: added/removed + snapshotId', out.added === 3 && out.removed === 1 && out.snapshotId === 'snap-2');
}

{
  check('delete: snapshotId', compactToolResult('delete_file', { deleted: 'old.txt', type: 'file', snapshotId: 'snap-3' }).snapshotId === 'snap-3');
  check('search: counts', compactToolResult('search_in_files', { query: 'foo', totalMatches: 7, returned: 7, filesScanned: 12 }).totalMatches === 7);
  check('list: count', compactToolResult('list_directory', { path: '.', items: [1, 2], count: 2 }).count === 2);
  check('error: normalised', compactToolResult('write_file', { error: 'EACCES' }).error === 'EACCES');
  check('null result stays null', compactToolResult('read_file', null) === null);
  check('unknown tool: falls back to output', compactToolResult('weird_tool', { output: 'ok' }).output === 'ok');
}

// ── foldUiHistory ────────────────────────────────────────────────────────────

{
  const bashResult = { success: true, exitCode: 0, command: 'ls', stdout: 'a.js\n', stderr: '' };
  const writeResult = { success: true, path: 'b.js', lineCount: 3, diff: { filePath: 'b.js', addedLines: 3, removedLines: 0, diffLines: [{ type: 'add', content: 'x' }], snapshotId: 'snap-9' } };

  const rows = [
    row(1, 'user', 'buat file', { role: 'user', content: 'buat file' }),
    row(2, 'assistant', null, { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'run_terminal', arguments: '{"command":"ls"}' } }] }),
    row(3, 'tool', JSON.stringify(bashResult), { role: 'tool', tool_call_id: 'c1', content: JSON.stringify(bashResult) }),
    row(4, 'assistant', null, { role: 'assistant', content: null, tool_calls: [{ id: 'c2', type: 'function', function: { name: 'write_file', arguments: '{"path":"b.js","content":"x"}' } }] }),
    row(5, 'tool', JSON.stringify(writeResult), { role: 'tool', tool_call_id: 'c2', content: JSON.stringify(writeResult) }),
    row(6, 'assistant', 'Selesai.', { role: 'assistant', content: 'Selesai.' }),
  ];

  const out = foldUiHistory(rows);
  check('fold: user + one assistant bubble', out.length === 2 && out[0].role === 'user' && out[1].role === 'assistant', `${out.length} bubbles`);

  const calls = out[1].steps || [];
  check('fold: both intermediate steps reach the answer', calls.length === 2, `${calls.length} steps`);
  check('fold: steps are live-shaped tool_call steps', calls.every((s) => s.type === 'tool_call'));
  check('fold: args parsed', calls[0]?.args?.command === 'ls' && calls[1]?.args?.path === 'b.js');
  check('fold: bash result re-attached', calls[0]?.result?.stdout === 'a.js\n');
  check('fold: write result re-attached', calls[1]?.result?.lineCount === 3 && calls[1]?.result?.snapshotId === 'snap-9');
  check('fold: join key not leaked to the UI', calls.every((c) => !('id' in c)));
  check('fold: diff collected for the card', out[1].diffs?.length === 1 && out[1].diffs[0].filePath === 'b.js');
  check('fold: created_at kept for the timeline timestamp', Boolean(out[1].created_at));
}

{
  // A turn that produced no result row (aborted mid-step) must still render.
  const rows = [
    row(1, 'assistant', 'Halo.', { role: 'assistant', content: 'Halo.' }),
    row(2, 'user', 'hai', { role: 'user', content: 'hai' }),
  ];
  const out = foldUiHistory(rows);
  check('fold: no calls → no steps field', out[0].steps === undefined);
  check('fold: plain turns survive', out.length === 2 && out[1].content === 'hai');
}

// ── Recorder: live events → messages.meta ────────────────────────────────────

const clock = () => {
  let t = 1_000;
  return { now: () => t, tick: (ms) => { t += ms; } };
};

{
  const c = clock();
  const rec = createTurnRecorder({ now: c.now });

  rec.observe('thinking', { content: 'perlu lihat folder dulu' });
  c.tick(3200);
  rec.observe('tool_call', { tool: 'list_directory', args: { path: 'src' } });
  c.tick(450);
  rec.observe('tool_result', { tool: 'list_directory', result: { path: 'src', count: 4, items: ['a', 'b'] } });
  c.tick(1800);
  rec.observe('thinking', { content: 'selesai' });
  c.tick(900);
  rec.observe('token', { content: 'ok' });          // not a timeline node
  rec.observe('done', { fullContent: 'ok' });

  const tl = rec.meta().timeline;
  check('recorder: thought + tool + thought, in order', tl.length === 3 && tl[0].type === 'thought' && tl[1].type === 'tool' && tl[2].type === 'thought');
  check('recorder: thought duration frozen at the next step', tl[0].durationMs === 3200, `${tl[0].durationMs}ms`);
  check('recorder: last thought closed by meta()', tl[2].durationMs === 900, `${tl[2].durationMs}ms`);
  check('recorder: tool step done with compacted result', tl[1].status === 'done' && tl[1].result.count === 4 && !('items' in tl[1].result));
  check('recorder: no meta when nothing happened', createTurnRecorder().meta() === null);
}

{
  // Tool result arriving for an unmatched call must not invent a step, and two
  // calls of the same tool pair with their results in order.
  const rec = createTurnRecorder({ now: () => 0 });
  rec.observe('tool_result', { tool: 'read_file', result: { path: 'ghost.js' } });
  check('recorder: orphan result ignored', rec.meta() === null);

  const rec2 = createTurnRecorder({ now: () => 0 });
  rec2.observe('tool_call', { tool: 'read_file', args: { path: 'a.js' } });
  rec2.observe('tool_call', { tool: 'read_file', args: { path: 'b.js' } });
  rec2.observe('tool_result', { tool: 'read_file', result: { path: 'b.js', totalLines: 1, returnedLines: 1 } });
  const tl2 = rec2.meta().timeline;
  check('recorder: result pairs with the newest open call', tl2[1].result?.path === 'b.js' && tl2[0].result === null);
}

// ── Siklus: meta → getUiHistory → steps ──────────────────────────────────────

{
  const c = clock();
  const rec = createTurnRecorder({ now: c.now });
  rec.observe('thinking', { content: 'menyiapkan jawaban' });
  c.tick(4200);
  rec.observe('thinking', { content: 'mulai menulis' });
  c.tick(700);
  const meta = rec.meta();

  // A turn with thought only — no tool call at all. This is the case that used
  // to reload as a bare paragraph with no timeline and no timestamp.
  const rows = [
    row(1, 'user', 'halo', { role: 'user', content: 'halo' }),
    row(2, 'assistant', 'Halo juga.', { role: 'assistant', content: 'Halo juga.' }, meta),
  ];
  const out = foldUiHistory(rows);

  check('replay: thought-only turn keeps its timeline', out[1].steps?.length === 2, `${out[1].steps?.length} steps`);
  check('replay: thought steps are live-shaped', out[1].steps[0].type === 'thinking' && out[1].steps[0].content === 'menyiapkan jawaban');
  check('replay: durationMs survives the round trip', out[1].steps[0].durationMs === 4200 && out[1].steps[1].durationMs === 700);
  check('replay: timestamp survives (created_at)', out[1].created_at === '2026-11-20 17:04:48');
  check('replay: no legacy toolCalls leftover', out[1].toolCalls === undefined);
}

{
  // meta as the JSON string older mysql2 builds hand back.
  const meta = {
    timeline: [
      { type: 'thought', text: 'x', at: 1, durationMs: 1500 },
      { type: 'tool', tool: 'run_terminal', args: { command: 'ls' }, at: 2, result: { stdout: 'a' }, error: null, status: 'done' },
    ],
  };
  const rows = [row(1, 'assistant', 'Selesai.', { role: 'assistant', content: 'Selesai.' }, JSON.stringify(meta))];
  const out = foldUiHistory(rows);
  check('replay: meta stored as JSON string still parses', out[0].steps?.length === 2 && out[0].steps[1].tool === 'run_terminal');
  check('replay: tool result re-attached from meta', out[0].steps[1].result.stdout === 'a');
}

{
  // Tool rows are still written alongside meta, so the diff card keeps coming
  // from them while the trace comes from the recorded timeline.
  const writeResult = { path: 'b.js', lineCount: 3, diff: { filePath: 'b.js', addedLines: 3, removedLines: 0, diffLines: [{ type: 'add', content: 'x' }], snapshotId: 'snap-9' } };
  const meta = {
    timeline: [
      { type: 'thought', text: 'tulis dulu', at: 1, durationMs: 2000 },
      { type: 'tool', tool: 'write_file', args: { path: 'b.js' }, at: 2, result: { path: 'b.js', lineCount: 3, snapshotId: 'snap-9' }, error: null, status: 'done' },
    ],
  };
  const rows = [
    row(1, 'assistant', null, { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'write_file', arguments: '{"path":"b.js"}' } }] }),
    row(2, 'tool', JSON.stringify(writeResult), { role: 'tool', tool_call_id: 'c1', content: JSON.stringify(writeResult) }),
    row(3, 'assistant', 'Selesai.', { role: 'assistant', content: 'Selesai.' }, JSON.stringify(meta)),
  ];
  const out = foldUiHistory(rows);
  check('replay: thought + tool turn keeps both rows', out[0].steps?.length === 2 && out[0].steps[0].type === 'thinking' && out[0].steps[1].tool === 'write_file');
  check('replay: diff merged onto the step from the tool row', out[0].steps[1].result?.diff?.filePath === 'b.js');
  check('replay: merged diff not drawn twice', out[0].diffs === undefined);
  check('replay: snapshotId available for the restore button', out[0].steps[1].result?.snapshotId === 'snap-9');
}

{
  // Backward compatibility: rows written before `meta` existed.
  const rows = [
    row(1, 'assistant', null, { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.js"}' } }] }),
    row(2, 'tool', JSON.stringify({ path: 'a.js', totalLines: 2, returnedLines: 2 }), { role: 'tool', tool_call_id: 'c1', content: JSON.stringify({ path: 'a.js', totalLines: 2, returnedLines: 2 }) }),
    row(3, 'assistant', 'Beres.', { role: 'assistant', content: 'Beres.' }, null),
  ];
  const out = foldUiHistory(rows);
  check('legacy: meta NULL falls back to the toolCalls fold', out[0].steps?.length === 1 && out[0].steps[0].tool === 'read_file');
  check('legacy: result still re-attached', out[0].steps[0].result?.totalLines === 2);
}

{
  const rows = [row(1, 'assistant', 'Beres.', { role: 'assistant', content: 'Beres.' }, '{not json')];
  const out = foldUiHistory(rows);
  check('legacy: malformed meta does not break the reload', out.length === 1 && out[0].content === 'Beres.' && out[0].steps === undefined);
}

// ── Write / Edit: diff + line counts survive save → getUiHistory ─────────────

const writeDiff = {
  filePath: 'src/note.txt',
  fileName: 'note.txt',
  addedLines: 4,
  removedLines: 0,
  diffLines: [
    { type: 'add', content: 'baris 1' },
    { type: 'add', content: 'baris 2' },
    { type: 'add', content: 'baris 3' },
    { type: 'add', content: 'baris 4' },
  ],
  truncated: false,
};

const editDiff = {
  filePath: 'src/app.js',
  fileName: 'app.js',
  addedLines: 3,
  removedLines: 1,
  diffLines: [
    { type: 'context', content: 'function main() {' },
    { type: 'remove', content: '  return 1;' },
    { type: 'add', content: '  return 2;' },
    { type: 'add', content: '  // catatan' },
    { type: 'add', content: '  // catatan 2' },
  ],
  truncated: false,
};

{
  // The turn exactly as the native loop emits it: thought, Write, Edit, answer.
  const c = clock();
  const rec = createTurnRecorder({ now: c.now });
  rec.observe('thinking', { content: 'menulis file' });
  c.tick(2000);
  rec.observe('tool_call', { tool: 'write_file', args: { path: 'src/note.txt', content: 'baris 1\nbaris 2\nbaris 3\nbaris 4' } });
  rec.observe('tool_result', {
    tool: 'write_file',
    result: { success: true, path: 'src/note.txt', lineCount: 4, bytesWritten: 32, diff: { ...writeDiff, snapshotId: 'snap-w' } },
  });
  c.tick(1200);
  rec.observe('tool_call', { tool: 'edit_file', args: { path: 'src/app.js' } });
  rec.observe('tool_result', {
    tool: 'edit_file',
    result: { success: true, path: 'src/app.js', totalLines: 5, diff: { ...editDiff, snapshotId: 'snap-e' } },
  });
  c.tick(800);
  const meta = rec.meta();

  const stored = meta.timeline.filter((s) => s.type === 'tool');
  check('write: diff stored in meta.timeline', stored[0].result?.diff?.diffLines?.length === 4, JSON.stringify(stored[0].result ?? null).slice(0, 80));
  check('write: lineCount stored for the "4 lines" badge', stored[0].result?.lineCount === 4);
  check('write: snapshotId survives for the Pulihkan button', stored[0].result?.diff?.snapshotId === 'snap-w');
  check('edit: added/removed stored for the "Added 3 lines" badge', stored[1].result?.added === 3 && stored[1].result?.removed === 1);
  check('edit: diff body stored', stored[1].result?.diff?.diffLines?.length === 5);

  // Save → getUiHistory → steps
  const rows = [
    row(1, 'user', 'tulis catatan', { role: 'user', content: 'tulis catatan' }),
    row(2, 'assistant', null, { role: 'assistant', content: null, tool_calls: [
      { id: 'w1', type: 'function', function: { name: 'write_file', arguments: '{"path":"src/note.txt"}' } },
      { id: 'e1', type: 'function', function: { name: 'edit_file', arguments: '{"path":"src/app.js"}' } },
    ] }),
    row(3, 'tool', JSON.stringify({ success: true, path: 'src/note.txt', lineCount: 4, diff: { ...writeDiff, snapshotId: 'snap-w' } }), { role: 'tool', tool_call_id: 'w1' }),
    row(4, 'tool', JSON.stringify({ success: true, path: 'src/app.js', diff: { ...editDiff, snapshotId: 'snap-e' } }), { role: 'tool', tool_call_id: 'e1' }),
    row(5, 'assistant', 'Selesai.', { role: 'assistant', content: 'Selesai.' }, meta),
  ];
  const out = foldUiHistory(rows);
  const bubble = out[1];   // out[0] is the user turn
  const steps = bubble.steps ?? [];
  const writeStep = steps.find((s) => s.tool === 'write_file');
  const editStep = steps.find((s) => s.tool === 'edit_file');

  check('cycle: write step replayed with its diff', writeStep?.result?.diff?.diffLines?.[0]?.content === 'baris 1');
  check('cycle: write step keeps lineCount', writeStep?.result?.lineCount === 4);
  check('cycle: edit step replayed with added/removed', editStep?.result?.added === 3 && editStep?.result?.removed === 1);
  check('cycle: edit step keeps its diff body', editStep?.result?.diff?.diffLines?.length === 5);
  check('cycle: snapshot ids reach the restore button', writeStep?.result?.diff?.snapshotId === 'snap-w' && editStep?.result?.diff?.snapshotId === 'snap-e');
  check('cycle: no duplicate diff nodes', bubble.diffs === undefined);
}

{
  // meta written before diffs were recorded: the full diff still sits in the
  // tool row, so the fold must borrow it instead of losing the preview.
  const oldMeta = {
    timeline: [
      { type: 'thought', text: 'menulis', at: 1, durationMs: 1000 },
      { type: 'tool', tool: 'write_file', args: { path: 'C:/ws/src/note.txt' }, at: 2, result: { path: 'src/note.txt', lineCount: 4 }, error: null, status: 'done' },
    ],
  };
  const rows = [
    row(1, 'tool', JSON.stringify({ path: 'src/note.txt', lineCount: 4, diff: { ...writeDiff, snapshotId: 'snap-w' } }), { role: 'tool', tool_call_id: 'w1' }),
    row(2, 'assistant', 'Selesai.', { role: 'assistant', content: 'Selesai.' }, JSON.stringify(oldMeta)),
  ];
  const out = foldUiHistory(rows);
  const step = out[0].steps?.find((s) => s.tool === 'write_file');
  check('legacy meta: diff borrowed from the tool row', step?.result?.diff?.diffLines?.length === 4);
  check('legacy meta: absolute args still match the relative diff path', step?.result?.diff?.filePath === 'src/note.txt');
  check('legacy meta: borrowed diff not also rendered alone', out[0].diffs === undefined);
}

{
  // A capped diff must stay usable: numbers kept, body clipped, never emptied.
  const huge = Array.from({ length: 4000 }, (_, i) => ({ type: 'add', content: `baris ${i} ${'x'.repeat(20)}` }));
  const capped = capDiff({ ...writeDiff, addedLines: 4000, diffLines: huge });
  check('cap: body clipped under the JSON budget', JSON.stringify(capped).length <= MAX_DIFF_CHARS, `${JSON.stringify(capped).length} chars`);
  check('cap: numbers + snapshot kept whole', capped.addedLines === 4000 && capped.diffLines.length > 0 && capped.truncated === true);
  check('cap: DiffBody still has lines to show', Array.isArray(capped.diffLines) && capped.diffLines[0].content.startsWith('baris 0'));

  const oneGiant = capDiff({ filePath: 'a.js', addedLines: 1, removedLines: 0, diffLines: [{ type: 'add', content: 'y'.repeat(50_000) }] });
  check('cap: single huge line clipped, not dropped', oneGiant.diffLines.length === 1 && oneGiant.diffLines[0].content.length < 50_000 && oneGiant.truncated === true);
  check('cap: null diff stays null', capDiff(null) === null && capDiff({ diffLines: [] }) === null);
}

// ── Text ordering: intro prose stays above the Write/Edit card ────────────────

{
  // Recorder: `text`/`delta` events become ordered timeline segments, merged.
  const c = clock();
  const rec = createTurnRecorder({ now: c.now });
  rec.observe('text', { content: 'Baik, ' });
  rec.observe('delta', { delta: 'saya akan buatkan file.' });
  c.tick(500);
  rec.observe('thinking', { content: 'menulis file' });
  c.tick(1000);
  rec.observe('tool_call', { tool: 'write_file', args: { path: 'a.js' } });
  rec.observe('tool_result', { tool: 'write_file', result: { path: 'a.js', lineCount: 2 } });
  c.tick(400);
  rec.observe('token', { content: 'Selesai.' });   // the answer streams as tokens → not a segment

  const tl = rec.meta().timeline;
  check('recorder: consecutive text/delta merge into one segment', tl[0].type === 'text' && tl[0].text === 'Baik, saya akan buatkan file.', JSON.stringify(tl[0]));
  check('recorder: text stays before the tool, token ignored', tl[1].type === 'thought' && tl[2].type === 'tool' && !tl.some((s) => s.type === 'token'));

  const steps = stepsFromMeta({ timeline: tl });
  check('replay: text re-emitted first, tool after it', steps[0].type === 'text' && steps[0].content === 'Baik, saya akan buatkan file.' && steps.findIndex((s) => s.tool === 'write_file') > 0);
}

{
  // Full cycle: intermediate row carries the intro text (no meta) + tool call;
  // the answer row carries the recorded timeline. After a reload the intro must
  // be ONE text step above the Write, not a second bubble, not duplicated.
  const writeResult = { success: true, path: 'a.js', lineCount: 2, diff: { filePath: 'a.js', addedLines: 2, removedLines: 0, diffLines: [{ type: 'add', content: 'x' }], snapshotId: 'snap-w' } };
  const meta = {
    timeline: [
      { type: 'text', text: 'Baik, saya akan buatkan file.', at: 1 },
      { type: 'thought', text: 'menulis file', at: 2, durationMs: 1000 },
      { type: 'tool', tool: 'write_file', args: { path: 'a.js' }, at: 3, result: { path: 'a.js', lineCount: 2, snapshotId: 'snap-w' }, error: null, status: 'done' },
    ],
  };
  const rows = [
    row(1, 'user', 'buat file', { role: 'user', content: 'buat file' }),
    row(2, 'assistant', 'Baik, saya akan buatkan file.', { role: 'assistant', content: 'Baik, saya akan buatkan file.', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'write_file', arguments: '{"path":"a.js"}' } }] }),
    row(3, 'tool', JSON.stringify(writeResult), { role: 'tool', tool_call_id: 'c1', content: JSON.stringify(writeResult) }),
    row(4, 'assistant', 'Selesai.', { role: 'assistant', content: 'Selesai.' }, JSON.stringify(meta)),
  ];
  const out = foldUiHistory(rows);
  check('cycle: intro row is not its own bubble', out.length === 2 && out[1].role === 'assistant', `${out.length} bubbles`);

  const steps = out[1].steps || [];
  const textIdx = steps.findIndex((s) => s.type === 'text');
  const writeIdx = steps.findIndex((s) => s.tool === 'write_file');
  check('cycle: intro text sits above the Write', textIdx === 0 && writeIdx > textIdx);
  check('cycle: intro text appears exactly once', steps.filter((s) => s.type === 'text').length === 1);
  check('cycle: closing answer is the bubble body, not a duplicate step', out[1].content === 'Selesai.' && !steps.some((s) => s.type === 'text' && s.content === 'Selesai.'));
  check('cycle: Write keeps its diff after the fold', steps[writeIdx]?.result?.diff?.snapshotId === 'snap-w');
}

// ── Error rows: surface after reload, hidden from the LLM context ─────────────

{
  const errMeta = { isError: true, timeline: [{ type: 'thought', text: 'reasoning then failure', at: 1, durationMs: 3000 }] };
  const rows = [
    row(1, 'user', 'halo', { role: 'user', content: 'halo' }),
    row(2, 'assistant', 'Request too large', { role: 'assistant', content: 'Request too large' }, JSON.stringify(errMeta)),
  ];
  const out = foldUiHistory(rows);
  check('error: red bubble survives reload (meta.isError)', out[1].isError === true && out[1].content === 'Request too large');
  check('error: the Thought block that streamed before the failure is kept', out[1].steps?.length === 1 && out[1].steps[0].type === 'thinking');
}

{
  const rows = [
    { raw_message: JSON.stringify({ role: 'user', content: 'hi' }), meta: null },
    { raw_message: JSON.stringify({ role: 'assistant', content: 'boom' }), meta: JSON.stringify({ isError: true, timeline: [] }) },
    { raw_message: JSON.stringify({ role: 'assistant', content: 'legacy boom', isError: true }), meta: null },
    { raw_message: JSON.stringify({ role: 'assistant', content: 'ok' }), meta: null },
  ];
  const kept = filterErrorRows(rows);
  check('llm history: meta.isError row excluded from the prompt', kept.length === 2);
  check('llm history: legacy raw_message.isError also excluded', kept.every((r) => !JSON.parse(r.raw_message).isError));
  check('llm history: ordinary rows survive', kept[0].raw_message.includes('hi') && kept[1].raw_message.includes('"ok"'));
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);