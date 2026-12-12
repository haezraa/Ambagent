import path from 'path';
import fs   from 'fs';
import { parseHttpUrl, isPrivateHost } from '../utils/webTools.js';

// Tools that can run without approval.
const SAFE_TOOLS = new Set(['read_file', 'search_files', 'search_in_files', 'list_directory']);

// Tools that require human approval before execution.
export const APPROVAL_REQUIRED_TOOLS = new Set(['write_file', 'edit_file', 'run_terminal', 'delete_file']);

/**
 * Tools that leave the machine. They are auto-approved in `off`/`smart` (a
 * web lookup cannot touch the workspace) and asked for in `manual` — except
 * when the target is private/loopback, which is always confirmed.
 *
 * The Ambagent Engine exposes `websearch` over MCP as `websearch_websearch` in
 * traces (`mcp__websearch__websearch` in permission ids), so MCP ids that name
 * a web tool are classified as well.
 */
export const NETWORK_TOOLS = new Set(['webfetch', 'websearch', 'websearch_websearch', 'web_fetch', 'web_search', 'fetch']);

export function isNetworkTool(toolName) {
  const name = String(toolName || '').toLowerCase();
  if (NETWORK_TOOLS.has(name)) return true;
  if (name.startsWith('mcp__')) return /(websearch|webfetch|web_search|web_fetch)/.test(name);
  // `<server>_<tool>` MCP ids from the engine, e.g. `websearch_websearch`.
  return /_(websearch|webfetch|web_search|web_fetch)$/.test(name);
}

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

  // Outbound web access is decided per mode (below) but a private/loopback
  // target is confirmed in EVERY mode, 'off' included.
  if (isNetworkTool(toolName)) {
    const target = networkTarget(toolName, args);
    if (target.error) {
      return { requireApproval: true, reason: target.error };
    }
    if (mode === 'off' || mode === 'smart') {
      return { requireApproval: false, reason: `Auto-approved (${mode}): public web access.` };
    }
    return {
      requireApproval: true,
      reason: `${toolName}${target.label ? ` (${target.label})` : ''} reaches the internet — approval required (manual).`,
    };
  }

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

// ── Network tools ────────────────────────────────────────────────────────────

/**
 * Target of a `webfetch`/`websearch` call: what to show in the dialog, and an
 * error when the URL points at the user's own machine or LAN.
 */
function networkTarget(toolName, args) {
  const wantsUrl = /fetch/i.test(String(toolName || ''));
  const rawUrl = ['url', 'URL', 'href', 'filePath']
    .map((key) => args?.[key])
    .find((value) => typeof value === 'string' && value.trim());
  const query = typeof args?.query === 'string' ? args.query.trim() : '';
  const label = rawUrl
    ? rawUrl.trim().slice(0, 200)
    : (query ? `query: ${query.slice(0, 120)}` : '');

  if (!rawUrl) {
    // A search needs no target; a fetch with no URL is never auto-approved.
    return wantsUrl
      ? { label, error: `${toolName} needs an http(s) URL — approval required.` }
      : { label };
  }
  const parsed = parseHttpUrl(rawUrl);
  if (parsed.error) return { label, error: parsed.error };
  if (isPrivateHost(parsed.url.hostname)) {
    return {
      label,
      error: `Refusing a private/loopback target (${parsed.url.hostname}) — approval required in every mode.`,
    };
  }
  return { label };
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
