import { exec } from 'child_process';
import { validatePath } from '../guardrails/enforcer.js';

// Commands allowed to run (prefix whitelist).
const ALLOWED_PREFIXES = [
  'npm ', 'npm.cmd ', 'npx ', 'node ', 'git ', 'ls', 'dir',
  'cat ', 'type ', 'echo ', 'pwd', 'cd ',
];

const BLOCKED_PATTERNS = [
  /rm\s+-rf/i, /del\s+\/[sqf]/i, /format\s+/i, /mkfs/i,
  /shutdown/i, /reboot/i, /curl\s+.*\|\s*(sh|bash)/i,
  /wget\s+.*\|\s*(sh|bash)/i, /eval\s*\(/i,
  /;\s*(rm|del|format)/i, /&&\s*(rm|del|format)/i,
];

export const toolDefinition = {
  type: 'function',
  function: {
    name: 'run_terminal',
    description:
      'Run a terminal command inside the project directory. ' +
      'Allowed commands: npm/npx/node scripts, git operations, directory listing. ' +
      'REQUIRES human approval before execution.',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description:
            'The command to run. Examples: "npm install", "npm run build", "git status".',
        },
        timeout_ms: {
          type: 'integer',
          description: 'Optional timeout in milliseconds. Defaults to 30000 (30 s). Max 120000.',
        },
      },
      required: ['command'],
    },
  },
};

export async function executeTool(args, projectRoot) {
  const { command, timeout_ms } = args;

  if (!command || typeof command !== 'string' || command.trim() === '') {
    return { error: 'command is required.' };
  }

  const cmd = command.trim();

  // Block dangerous patterns regardless of prefix.
  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(cmd)) {
      return { error: `Blocked: command matches dangerous pattern "${pattern}".` };
    }
  }

  // Allow only whitelisted command prefixes.
  const isAllowed = ALLOWED_PREFIXES.some((p) => cmd.toLowerCase().startsWith(p.toLowerCase()));
  if (!isAllowed) {
    return {
      error: `Command not permitted: "${cmd}". Allowed prefixes: ${ALLOWED_PREFIXES.join(', ')}.`,
    };
  }

  const timeout = Math.min(timeout_ms || 30000, 120000);

  // Every command runs inside the session's own workspace folder.
  const rootCheck = validatePath('.', projectRoot);
  if (!rootCheck.valid) {
    return { error: `Invalid project workspace: ${rootCheck.error}` };
  }
  const cwd = rootCheck.resolvedRoot;

  return new Promise((resolve) => {
    exec(cmd, { cwd, timeout, shell: true }, (err, stdout, stderr) => {
      resolve({
        success: !err || err.code === 0,
        exitCode: err ? err.code : 0,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        command: cmd,
        cwd,
      });
    });
  });
}
