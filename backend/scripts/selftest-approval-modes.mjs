/**
 * Self-test for approval modes (manual / smart / off).
 *
 * checkAction() is the single decision point agentLoop calls before executing
 * a tool, and validatePath() is the workspace guard that must hold in EVERY
 * mode — including 'off'.
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { checkAction, resolveApprovalMode, validatePath } from '../src/guardrails/enforcer.js';

const fails = [];
const check = (label, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? ' :: ' + extra : ''}`);
  if (!ok) fails.push(label);
};

const needs = (mode, toolName, args, expected, label) => {
  const got = checkAction({ toolName, args, approvalMode: mode });
  check(`${mode} · ${toolName}${label ? ` · ${label}` : ''} → ${expected ? 'ask' : 'run'}`, got.requireApproval === expected, got.reason || '');
};

console.log('\n— manual —');
for (const tool of ['write_file', 'edit_file', 'delete_file', 'run_terminal']) {
  needs('manual', tool, { path: 'a.txt', command: 'ls' }, true);
}
for (const tool of ['read_file', 'list_directory', 'search_files']) {
  needs('manual', tool, { path: 'a.txt' }, false);
}

console.log('\n— smart —');
needs('smart', 'write_file', { path: 'a.txt', content: 'x' }, false);
needs('smart', 'edit_file',  { path: 'a.txt', old_text: 'a', new_text: 'b' }, false);
needs('smart', 'delete_file', { path: 'a.txt' }, true);
needs('smart', 'read_file',  { path: 'a.txt' }, false);

// Safe dev / inspection commands.
for (const command of [
  'npm test', 'npm run build', 'npm install', 'npm install --save-dev vite',
  'node scripts/selftest.mjs', 'git status', 'git diff', 'git log --oneline -5',
  'ls -la', 'dir', 'pwd', 'echo hi', 'cat package.json', 'type package.json',
]) {
  needs('smart', 'run_terminal', { command }, false, command);
}

// Destructive / privileged commands.
for (const command of [
  'rm -rf build', 'del a.txt', 'rmdir /s/q dist', 'rd /s /q dist',
  'mv a b', 'move a b', 'git reset --hard', 'git clean -fd',
  'git push origin main', 'git checkout -- src', 'sudo apt install x',
  'chmod 777 file', 'chown root file', 'kill 1234', 'taskkill /F /IM node.exe',
  'format C:', 'mkfs.ext4 /dev/sda1',
]) {
  needs('smart', 'run_terminal', { command }, true, command);
}

// Chaining / pipes / subshell: each segment judged separately.
for (const command of [
  'ls && rm -rf dist',
  'npm test; git push',
  'echo hi | rm -rf x',
  'git status && git push',
  'cat file | sudo tee /etc/x',
  'node -e "$(rm -rf x)"',
  'echo `rm -rf x`',
  'ls\nrm -rf x',
  'npm run build & rm -rf x',
]) {
  needs('smart', 'run_terminal', { command }, true, command);
}

// Missing/garbage command is never auto-approved.
needs('smart', 'run_terminal', {}, true, 'no command');
needs('smart', 'run_terminal', { command: '   ' }, true, 'blank');
needs('smart', 'run_terminal', { command: 42 }, true, 'non-string');

console.log('\n— off —');
for (const tool of ['write_file', 'edit_file', 'delete_file', 'run_terminal']) {
  needs('off', tool, { path: 'a.txt', command: 'rm -rf /' }, false);
}
for (const tool of ['read_file', 'list_directory']) {
  needs('off', tool, { path: 'a.txt' }, false);
}

console.log('\n— web tools follow the mode, private targets never do —');
// manual asks for a public lookup; smart/off run it straight away.
needs('manual', 'webfetch', { url: 'https://example.com/docs' }, true);
needs('manual', 'websearch', { query: 'express 5 async' }, true);
needs('smart', 'webfetch', { url: 'https://example.com/docs' }, false);
needs('smart', 'websearch', { query: 'express 5 async' }, false);
needs('off', 'webfetch', { url: 'https://example.com/docs' }, false);
needs('off', 'websearch', { query: 'express 5 async' }, false);

// The engine's MCP id for the same tool must be classified identically.
needs('smart', 'mcp__websearch__websearch', { query: 'express 5 async' }, false);
needs('manual', 'mcp__websearch__websearch', { query: 'express 5 async' }, true);

// Loopback / LAN is confirmed in EVERY mode, 'off' included.
for (const mode of ['manual', 'smart', 'off']) {
  for (const url of ['http://127.0.0.1:3000/admin', 'http://localhost/', 'http://192.168.1.10/', 'http://10.0.0.5/', 'http://[::1]/']) {
    needs(mode, 'webfetch', { url }, true, url);
  }
  // A broken URL cannot slip through as auto-approved either.
  needs(mode, 'webfetch', {}, true, 'no url');
}

// The reason names the target so the dialog is useful.
const webDesc = checkAction({ toolName: 'webfetch', args: { url: 'https://example.com/x' }, approvalMode: 'manual' });
check('web reason carries the URL', /example\.com/.test(webDesc.reason || ''), webDesc.reason);
const searchDesc = checkAction({ toolName: 'websearch', args: { query: 'prisma migration' }, approvalMode: 'manual' });
check('search reason carries the query', /prisma migration/.test(searchDesc.reason || ''), searchDesc.reason);

console.log('\n— mode coercion —');
check('unknown mode → manual', resolveApprovalMode('yolo') === 'manual');
check('undefined mode → manual', resolveApprovalMode(undefined) === 'manual');
check('"off" preserved', resolveApprovalMode('off') === 'off');

console.log('\n— workspace guard holds in every mode —');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-approval-'));
fs.mkdirSync(path.join(root, 'src'));
fs.writeFileSync(path.join(root, 'src', 'inside.txt'), 'ok');

for (const mode of ['manual', 'smart', 'off']) {
  // 'off' auto-runs the tool, but validatePath must still reject the escape.
  const decision = checkAction({ toolName: 'delete_file', args: { path: '../outside.txt' }, approvalMode: mode });
  check(`${mode} · decision made`, typeof decision.requireApproval === 'boolean');

  const escape = validatePath('../outside.txt', root);
  check(`${mode} · ../escape rejected`, escape.valid === false, escape.error || '');

  const abs = validatePath(path.join(root, '..', 'outside.txt'), root);
  check(`${mode} · absolute escape rejected`, abs.valid === false, abs.error || '');

  const inside = validatePath('src/inside.txt', root);
  check(`${mode} · inside allowed`, inside.valid === true);
}

fs.rmSync(root, { recursive: true, force: true });

console.log(fails.length === 0 ? '\nALL PASS' : `\nFAILURES: ${fails.join(', ')}`);
process.exit(fails.length === 0 ? 0 : 1);