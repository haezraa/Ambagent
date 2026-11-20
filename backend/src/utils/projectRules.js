/**
 * src/utils/projectRules.js
 * -------------------------
 * Per-project rules: `AMBAGENT.md` / `AGENTS.md` read from the root of the
 * session workspace and injected into the system prompt, so a new chat inherits
 * the project's conventions without the user repeating them every turn.
 *
 * Both files are capped at MAX_RULES_CHARS: a light local model (`qwen3.5:4b`)
 * loses the thread once the prompt grows past a few thousand characters, so a
 * bigger file is truncated with an explicit marker instead of silently blowing
 * up the context window.
 */

import fs   from 'fs';
import path from 'path';

export const MAX_RULES_CHARS = 8000;
export const RULES_FILES = ['AMBAGENT.md', 'AGENTS.md'];

/** Windows paths are case-insensitive; compare accordingly. */
const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);

/**
 * Read one rule file from the workspace root.
 * Returns null when it is missing, not a regular file, or resolves outside the root.
 */
function readRulesFile(projectRoot, fileName) {
  const root = path.resolve(projectRoot);
  const expected = path.join(root, fileName);

  let real;
  try {
    real = fs.realpathSync(expected);
  } catch (_) {
    return null; // Missing file: the common case.
  }

  // A symlink at the workspace root pointing elsewhere must not leak file contents.
  let realRoot;
  try {
    realRoot = fs.realpathSync(root);
  } catch (_) {
    realRoot = root;
  }
  if (norm(real) !== norm(path.join(realRoot, fileName))) return null;

  try {
    if (!fs.statSync(real).isFile()) return null;
    const raw = fs.readFileSync(real, 'utf8');
    if (raw.length <= MAX_RULES_CHARS) return raw;
    return `${raw.slice(0, MAX_RULES_CHARS)}\n\n[${fileName} dipotong pada ${MAX_RULES_CHARS} karakter]`;
  } catch (_) {
    return null;
  }
}

/**
 * Load the workspace's rule files.
 *
 * @param {string} projectRoot - root of the active session workspace
 * @returns {{ ambagentMd: string|null, agentsMd: string|null, combinedText: string }}
 */
export function loadProjectRules(projectRoot) {
  const rules = { ambagentMd: null, agentsMd: null, combinedText: '' };
  if (typeof projectRoot !== 'string' || !projectRoot.trim()) return rules;

  rules.ambagentMd = readRulesFile(projectRoot, RULES_FILES[0]);
  rules.agentsMd   = readRulesFile(projectRoot, RULES_FILES[1]);

  rules.combinedText = [
    ['AMBAGENT.md', rules.ambagentMd],
    ['AGENTS.md',   rules.agentsMd],
  ]
    .filter(([, text]) => text)
    .map(([name, text]) => `### ${name}\n\n${text}`)
    .join('\n\n');

  return rules;
}

/** The whole `PROJECT-SPECIFIC INSTRUCTIONS` block, or '' when the workspace has no rules. */
export function buildProjectRulesSection(projectRoot) {
  const { ambagentMd, agentsMd, combinedText } = loadProjectRules(projectRoot);
  if (!combinedText) return '';

  return [
    '## PROJECT-SPECIFIC INSTRUCTIONS',
    '',
    `This workspace defines its own rules below (AMBAGENT.md: ${ambagentMd ? 'yes' : 'no'},`,
    `AGENTS.md: ${agentsMd ? 'yes' : 'no'}). They OVERRIDE the defaults above whenever they`,
    'conflict. Follow them exactly, and do not ask the user to repeat them.',
    '',
    combinedText,
  ].join('\n');
}
