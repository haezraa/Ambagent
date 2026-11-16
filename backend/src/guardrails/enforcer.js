import path from 'path';
import fs   from 'fs';

// Tools that can run without approval.
const SAFE_TOOLS = new Set(['read_file', 'search_files', 'list_directory']);

// Tools that require human approval before execution.
export const APPROVAL_REQUIRED_TOOLS = new Set(['write_file', 'edit_file', 'run_terminal', 'delete_file']);

// Suspicious patterns in arguments that flag even safe tools for review.
const SUSPICIOUS_PATTERNS = [
  /\bexec\b/i,
  /\bspawn\b/i,
  /\brm\b/i,
  /\bchmod\b/i,
  /\bchown\b/i,
  /\beval\b/i,
  /\bdd\b/i,
  /\btruncate\b/i,
  /\brmdir\b/i,
];

/**
 * Decides whether a tool call is safe to execute automatically.
 * Returns { safe: true } for tools that can run immediately,
 * or { safe: false, reason } for tools that need approval (or are blocked).
 */
export function checkAction({ toolName, args }) {
  // Approval-required tools are always flagged (not blocked, just need approval).
  if (APPROVAL_REQUIRED_TOOLS.has(toolName)) {
    return {
      safe: false,
      reason: `Tool "${toolName}" requires human approval before execution.`,
    };
  }

  if (!SAFE_TOOLS.has(toolName)) {
    return {
      safe: false,
      reason: `Tool "${toolName}" is not in the whitelist.`,
    };
  }

  const argsString = JSON.stringify(args || {});
  for (const pattern of SUSPICIOUS_PATTERNS) {
    if (pattern.test(argsString)) {
      return {
        safe: false,
        reason: `Tool arguments contain suspicious keyword matching ${pattern}.`,
      };
    }
  }

  return { safe: true };
}

/**
 * Validates that a path stays within the given project root (path traversal
 * guard). `projectRoot` is the *session's* workspace — never a global env value.
 *
 * @returns {{ valid: true, resolvedPath: string, resolvedRoot: string }
 *          | { valid: false, error: string }}
 */
export function validatePath(requestedPath, projectRoot) {
  if (!requestedPath || typeof requestedPath !== 'string') {
    return { valid: false, error: 'requestedPath must be a non-empty string.' };
  }
  if (!projectRoot || typeof projectRoot !== 'string') {
    return { valid: false, error: 'No active project workspace for this session.' };
  }

  // Resolve the root (real path when possible) and make sure it is a directory.
  let resolvedRoot;
  try {
    resolvedRoot = fs.realpathSync(path.resolve(projectRoot));
  } catch (_) {
    resolvedRoot = path.resolve(projectRoot);
  }

  try {
    if (!fs.statSync(resolvedRoot).isDirectory()) {
      return { valid: false, error: `Project workspace "${resolvedRoot}" is not a directory.` };
    }
  } catch (_) {
    return { valid: false, error: `Project workspace "${resolvedRoot}" does not exist.` };
  }

  let candidate = path.isAbsolute(requestedPath)
    ? path.normalize(requestedPath)
    : path.resolve(resolvedRoot, requestedPath);

  // Follow symlinks/junctions on paths that already exist so a link inside the
  // workspace cannot be used to escape it.
  try {
    candidate = fs.realpathSync(candidate);
  } catch (_) {
    // Path does not exist yet (e.g. write_file creating a new file) — keep it.
  }

  // Windows paths are case-insensitive; compare accordingly.
  const normalize = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  const cmpRoot = normalize(resolvedRoot);
  const cmpCandidate = normalize(candidate);
  const rootWithSep = cmpRoot.endsWith(path.sep) ? cmpRoot : cmpRoot + path.sep;

  if (cmpCandidate !== cmpRoot && !cmpCandidate.startsWith(rootWithSep)) {
    return {
      valid: false,
      error: `Path traversal detected. "${candidate}" is outside project root "${resolvedRoot}".`,
    };
  }

  return { valid: true, resolvedPath: candidate, resolvedRoot };
}
