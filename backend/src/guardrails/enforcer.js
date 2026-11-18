import path from 'path';
import fs   from 'fs';

// Tools that can run without approval.
const SAFE_TOOLS = new Set(['read_file', 'search_files', 'search_in_files', 'list_directory']);

// Tools that require human approval before execution.
export const APPROVAL_REQUIRED_TOOLS = new Set(['write_file', 'edit_file', 'run_terminal', 'delete_file']);

export const APPROVAL_MODES = ['manual', 'smart', 'off'];

/** Coerce anything the client sends into a known mode (default: manual). */
export function resolveApprovalMode(mode) {
  return APPROVAL_MODES.includes(mode) ? mode : 'manual';
}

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
 * Decides whether a tool call needs the approval dialog.
 *
 * `approvalMode` only controls the dialog. Path confinement (`validatePath`)
 * and the "never delete the root" check live inside each tool and apply in
 * EVERY mode, including 'off'.
 *
 * @returns {{ requireApproval: boolean, reason?: string }}
 */
export function checkAction({ toolName, args, approvalMode = 'manual' }) {
  const mode = resolveApprovalMode(approvalMode);

  // Off: execute immediately. Workspace guards still run inside the tools.
  if (mode === 'off') {
    return { requireApproval: false, reason: 'Approval mode is off.' };
  }

  const risky = APPROVAL_REQUIRED_TOOLS.has(toolName);

  if (mode === 'smart') {
    if (toolName === 'write_file' || toolName === 'edit_file') {
      return { requireApproval: false, reason: 'Auto-approved (smart): file edits are reviewable in chat.' };
    }
    if (toolName === 'delete_file') {
      return { requireApproval: true, reason: 'delete_file is destructive — approval required (smart).' };
    }
    if (toolName === 'run_terminal') {
      return terminalNeedsApproval(args?.command)
        ? { requireApproval: true, reason: 'Command can modify or delete data — approval required (smart).' }
        : { requireApproval: false, reason: 'Auto-approved (smart): safe dev command.' };
    }
  }

  // Manual (and anything risky smart mode does not know about).
  if (risky) {
    return {
      requireApproval: true,
      reason: `Tool "${toolName}" requires human approval before execution.`,
    };
  }

  if (!SAFE_TOOLS.has(toolName)) {
    return {
      requireApproval: true,
      reason: `Tool "${toolName}" is not in the whitelist.`,
    };
  }

  const argsString = JSON.stringify(args || {});
  for (const pattern of SUSPICIOUS_PATTERNS) {
    if (pattern.test(argsString)) {
      return {
        requireApproval: true,
        reason: `Tool arguments contain suspicious keyword matching ${pattern}.`,
      };
    }
  }

  return { requireApproval: false };
}

// ── Smart-mode terminal classification ───────────────────────────────────────
// ponytail: allowlist of dev commands, no shell parser. Unknown command → ask.

/** A command may run unattended only when its first word is in this allowlist. */
const SAFE_COMMANDS = [
  /^npm\s+(test|run\s+[\w:.-]+|install)\b/i,
  /^node\b/i,
  /^git\s+(status|diff|log)\b/i,
  /^(ls|dir|pwd|echo|cat|type)\b/i,
];

const DANGEROUS_HEADS = new Set([
  'rm', 'del', 'rmdir', 'rd', 'mv', 'move', 'sudo', 'chmod', 'chown',
  'kill', 'taskkill', 'format', 'mkfs',
]);

const DANGEROUS_GIT = /\bgit\s+(reset|clean|push|checkout\s+--)/i;

/** Chaining / pipes / subshells: each segment is judged on its own. */
const CHAIN_SPLIT = /;|&&|\|\||\||&|\n|\$\(|`/;

function segmentNeedsApproval(segment) {
  const cmd = segment.trim();
  if (!cmd) return false;
  if (DANGEROUS_GIT.test(cmd)) return true;
  const head = cmd.split(/\s+/)[0].toLowerCase().replace(/^["']|["']$/g, '');
  if (DANGEROUS_HEADS.has(head)) return true;
  return !SAFE_COMMANDS.some((re) => re.test(cmd));
}

function terminalNeedsApproval(command) {
  if (typeof command !== 'string' || !command.trim()) return true;
  return command.split(CHAIN_SPLIT).some(segmentNeedsApproval);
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
