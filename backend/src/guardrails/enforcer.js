/**
 * src/guardrails/enforcer.js
 * --------------------------
 * Security guardrail layer that sits between the agent loop and tool execution.
 *
 * Two exports:
 *   checkAction(toolName, args) → { safe, reason? }
 *   validatePath(requestedPath, projectRoot) → { valid, resolvedPath?, error? }
 *
 * Purpose:
 *  - Prevent the LLM from being tricked (prompt injection) into calling
 *    dangerous tools or accessing files outside the project root.
 *  - Keep the agent strictly read-only by whitelisting only safe tool names.
 */

import path from 'path';
import fs   from 'fs';

// ── Whitelist ────────────────────────────────────────────────────────────────
// Only these tool names are considered safe without human approval.
const SAFE_TOOLS = new Set(['read_file', 'search_files']);

// ── Suspicious argument patterns ─────────────────────────────────────────────
// If any argument value (serialised to a string) matches one of these patterns
// the call is considered risky regardless of the tool name, because it may
// indicate prompt-injection attempting to smuggle shell commands into args.
const SUSPICIOUS_PATTERNS = [
  /\bexec\b/i,
  /\bspawn\b/i,
  /\brm\b/i,
  /\bdelete\b/i,
  /\bwrite\b/i,
  /\bchmod\b/i,
  /\bchown\b/i,
  /\beval\b/i,
  /\bdd\b/i,
  /\btruncate\b/i,
  /\bmkdir\b/i,
  /\brmdir\b/i,
];

/**
 * Decides whether a tool call is safe to execute automatically.
 *
 * @param {object} options
 * @param {string} options.toolName - Name of the tool being invoked.
 * @param {object} options.args     - Arguments object passed to the tool.
 *
 * @returns {{ safe: boolean, reason?: string }}
 */
export function checkAction({ toolName, args }) {
  // 1. Tool name must be in the whitelist.
  if (!SAFE_TOOLS.has(toolName)) {
    return {
      safe  : false,
      reason: `Tool "${toolName}" is not in the read-only whitelist. Only read_file and search_files are permitted.`,
    };
  }

  // 2. Scan argument values for suspicious substrings.
  //    We stringify each value so objects/arrays are also checked.
  const argsString = JSON.stringify(args || {});
  for (const pattern of SUSPICIOUS_PATTERNS) {
    if (pattern.test(argsString)) {
      return {
        safe  : false,
        reason: `Tool arguments contain a suspicious keyword matching pattern ${pattern}. Args: ${argsString.slice(0, 200)}`,
      };
    }
  }

  return { safe: true };
}

/**
 * Validates that a requested file/directory path is within the project root,
 * preventing path traversal attacks (e.g., "../../etc/passwd").
 *
 * @param {string} requestedPath - Path provided by the LLM (may be relative).
 * @param {string} projectRoot   - Absolute path of the allowed project root.
 *
 * @returns {{ valid: boolean, resolvedPath?: string, error?: string }}
 */
export function validatePath(requestedPath, projectRoot) {
  if (!requestedPath || typeof requestedPath !== 'string') {
    return { valid: false, error: 'requestedPath must be a non-empty string.' };
  }

  // Resolve the absolute projectRoot (in case it was given as relative).
  let resolvedRoot;
  try {
    resolvedRoot = fs.realpathSync(path.resolve(projectRoot));
  } catch (_) {
    // realpathSync fails if the directory doesn't exist yet; fall back to resolve.
    resolvedRoot = path.resolve(projectRoot);
  }

  // Resolve the requested path relative to the project root.
  // We support both absolute paths and paths relative to the project root.
  const candidate = path.isAbsolute(requestedPath)
    ? path.normalize(requestedPath)
    : path.resolve(resolvedRoot, requestedPath);

  // Security check: the resolved path must start with resolvedRoot + separator.
  // Adding the separator prevents "/project-root-extra" from matching "/project-root".
  const rootWithSep = resolvedRoot.endsWith(path.sep)
    ? resolvedRoot
    : resolvedRoot + path.sep;

  if (candidate !== resolvedRoot && !candidate.startsWith(rootWithSep)) {
    return {
      valid: false,
      error: `Path traversal detected. "${candidate}" is outside the project root "${resolvedRoot}".`,
    };
  }

  return { valid: true, resolvedPath: candidate };
}
