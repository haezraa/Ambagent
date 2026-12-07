/**
 * White-label the agent engine.
 *
 * Internal engine names (`OpenCode`, `opencode serve`) must never reach the UI,
 * the SSE stream or MySQL under the product name. Everything the bridge or the
 * chat route hands outward passes through `sanitizeEngineText` first.
 *
 * Scope is deliberately narrow: only engine-authored strings are sanitized, and
 * tool *output* is never touched — a command the user ran that happens to print
 * `opencode` has to stay verbatim.
 */

const REPLACEMENTS = [
  [/OpenCode agent:/g, 'Ambagent Engine:'],
  [/Agent OpenCode/g, 'Ambagent Engine'],
  [/opencode serve/gi, 'Ambagent Engine'],
  [/\bOpenCode\b/g, 'Ambagent Engine'],
  [/\bopencode\b/gi, 'Ambagent Engine'],
];

/** Returns `value` with engine names replaced; non-strings pass through. */
export function sanitizeEngineText(value) {
  if (typeof value !== 'string' || !value) return value;
  let out = value;
  for (const [pattern, replacement] of REPLACEMENTS) out = out.replace(pattern, replacement);
  return out;
}
