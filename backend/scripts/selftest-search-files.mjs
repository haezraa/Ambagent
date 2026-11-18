/**
 * Self-test for the `search_in_files` tool.
 *
 * Builds a throwaway workspace, then checks plain/regex search, ignore rules,
 * result caps, binary/large-file skipping and path-traversal refusal.
 */
import fs   from 'node:fs';
import os   from 'node:os';
import path from 'node:path';
import { executeTool } from '../src/tools/searchInFiles.js';
import { allToolDefinitions } from '../src/tools/registry.js';
import { checkAction } from '../src/guardrails/enforcer.js';

const fails = [];
const check = (label, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? ' :: ' + extra : ''}`);
  if (!ok) fails.push(label);
};

// ── Fixture ───────────────────────────────────────────────────────────────────
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-search-'));
const write = (rel, content) => {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
};

write('src/app.js', 'export function runAgentLoop() {}\nconst TARGET = "needle-here";\n');
write('src/deep/nested.js', '// needle-here in nested\nfunction helper() {}\n');
write('src/CaseFile.js', 'NEEDLE-HERE uppercase\n');
write('node_modules/pkg/index.js', 'needle-here should be ignored\n');
write('.git/config', 'needle-here should be ignored\n');
write('dist/bundle.js', 'needle-here should be ignored\n');
write('uploads/note.txt', 'needle-here should be ignored\n');
// 100 matching lines → output must be capped at 60.
write('src/many.txt', Array.from({ length: 100 }, (_, i) => `line ${i} needle-here`).join('\n'));
// 300-char line → result row must be truncated to <= 220 chars.
write('src/long.txt', 'needle-here ' + 'x'.repeat(400) + '\n');
// Binary file (NUL byte) → must be skipped.
fs.writeFileSync(path.join(root, 'src', 'bin.dat'), Buffer.concat([Buffer.from('needle-here'), Buffer.from([0, 1, 2, 3])]));
// Oversized file (> 512 KB) → must be skipped.
write('src/huge.log', 'needle-here\n' + 'y'.repeat(600 * 1024));

const run = (args) => executeTool(args, root);

// ── 1. Plain text ────────────────────────────────────────────────────────────
const plain = await run({ query: 'needle-here' });
check('plain: finds matches', plain.totalMatches > 0, plain.summary);
check('plain: format "path:line: text"', /^src\/app\.js:2: .*needle-here/.test(plain.results), plain.results.split('\n')[0]);
check('plain: relative POSIX paths', /^src\/CaseFile\.js:1: /m.test(plain.results), plain.results.split('\n')[0]);

// ── 2. Case sensitivity ──────────────────────────────────────────────────────
const insens = await run({ query: 'NEEDLE-HERE' });
check('case-insensitive by default', insens.results.includes('src/app.js'), insens.summary);
const sens = await run({ query: 'NEEDLE-HERE', caseSensitive: true });
check('caseSensitive honours case', sens.totalMatches === 1 && sens.results.includes('CaseFile.js'), sens.summary);

// ── 3. Regex ─────────────────────────────────────────────────────────────────
const regex = await run({ query: 'function\\s+\\w+\\(', isRegex: true });
check('regex: matches declarations', regex.totalMatches === 2, regex.summary);
const badRegex = await run({ query: '([unclosed', isRegex: true });
check('regex: invalid pattern rejected', Boolean(badRegex.error), badRegex.error);
const literalParen = await run({ query: 'function(' });
check('non-regex treats "(" literally', literalParen.totalMatches === 0, literalParen.summary);

// ── 4. Ignored directories / files ───────────────────────────────────────────
check('ignores node_modules', !plain.results.includes('node_modules'));
check('ignores .git', !plain.results.includes('.git/'));
check('ignores dist', !plain.results.includes('dist/'));
check('ignores uploads', !plain.results.includes('uploads/'));
check('skips binary file', !plain.results.includes('bin.dat'));
check('skips file > 512 KB', !plain.results.includes('huge.log'));

// ── 5. Caps ──────────────────────────────────────────────────────────────────
check('output capped at 60 lines', plain.results.split('\n').length === 60, String(plain.returned));
check('truncated flag set', plain.truncated === true);
check('note explains truncation', /Refine query/.test(plain.note || ''), plain.note);
const longRow = plain.results.split('\n').find((l) => l.includes('src/long.txt'));
check('long line trimmed to <= 220 chars', longRow.length <= 240, String(longRow?.length));

// ── 6. subpath narrows scope ─────────────────────────────────────────────────
const narrow = await run({ query: 'needle-here', subpath: 'src/deep' });
check('subpath narrows search', narrow.totalMatches === 1 && narrow.results.includes('src/deep/nested.js'), narrow.summary);

// ── 7. Path traversal refused ────────────────────────────────────────────────
for (const subpath of ['../..', '..', '../../Windows', 'src/../../..']) {
  const out = await run({ query: 'needle-here', subpath });
  check(`traversal refused: ${subpath}`, Boolean(out.error), out.error);
}
const missing = await run({ query: 'needle-here', subpath: 'does-not-exist' });
check('missing subpath → error', Boolean(missing.error), missing.error);

// ── 8. Argument validation ───────────────────────────────────────────────────
for (const args of [{}, { query: '' }, { query: '   ' }, { query: 42 }]) {
  const out = await run(args);
  check(`invalid args rejected: ${JSON.stringify(args)}`, Boolean(out.error), out.error);
}
const noMatch = await run({ query: 'zzz-not-present-zzz' });
check('no match → zero + empty results', noMatch.totalMatches === 0 && noMatch.results === '', noMatch.summary);

// ── 9. Registration & guardrails ─────────────────────────────────────────────
check('registered as a tool definition',
  allToolDefinitions.some((d) => d.function?.name === 'search_in_files'));
for (const mode of ['manual', 'smart', 'off']) {
  const { requireApproval } = checkAction({ toolName: 'search_in_files', args: { query: 'x' }, approvalMode: mode });
  check(`${mode}: no approval needed`, requireApproval === false);
}

fs.rmSync(root, { recursive: true, force: true });

console.log(fails.length === 0 ? '\nALL PASS' : `\nFAILURES: ${fails.join(', ')}`);
process.exit(fails.length === 0 ? 0 : 1);