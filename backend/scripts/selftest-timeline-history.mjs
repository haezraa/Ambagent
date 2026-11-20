/**
 * scripts/selftest-timeline-history.mjs
 * -------------------------------------
 * Checks the two pure pieces the agent timeline depends on when a page reload
 * rebuilds the steps from MySQL:
 *
 *   - `compactToolResult` (src/utils/toolSummary.js) — trims a live tool result
 *     down to what the UI shows, without shipping file contents.
 *   - `foldUiHistory` (src/db/queries.js) — folds stored `messages` rows back
 *     into bubbles and re-pairs each tool call with its result, so the reloaded
 *     timeline matches the live SSE stream.
 *
 * No database is touched: `getPool()` is lazy, so importing the query module is
 * side-effect free and the fold is fed synthetic rows shaped like real ones.
 *
 * Run: node scripts/selftest-timeline-history.mjs
 */

import { compactToolResult } from '../src/utils/toolSummary.js';
import { foldUiHistory } from '../src/db/queries.js';

let failures = 0;
function check(label, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
}

const row = (id, role, content, raw) => ({
  id,
  role,
  content,
  raw_message: JSON.stringify(raw ?? { role, content }),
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

  const calls = out[1].toolCalls || [];
  check('fold: both intermediate steps reach the answer', calls.length === 2, `${calls.length} calls`);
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
  check('fold: no calls → no toolCalls field', out[0].toolCalls === undefined);
  check('fold: plain turns survive', out.length === 2 && out[1].content === 'hai');
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
