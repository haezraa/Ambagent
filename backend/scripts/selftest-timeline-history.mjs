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
import { foldUiHistory } from '../src/db/queries.js';
import { createTurnRecorder, stepsFromMeta } from '../src/utils/turnTimeline.js';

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
  check('replay: diff still collected from the tool row', out[0].diffs?.[0]?.filePath === 'b.js');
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

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
