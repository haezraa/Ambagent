/** Approval mode: persisted per-browser, sent with every POST /api/chat. */
export const APPROVAL_MODE_KEY = 'ambagent_approval_mode';

export const APPROVAL_MODES = [
  { id: 'manual', label: 'Manual', hint: 'Ask before actions that require approval' },
  { id: 'smart',  label: 'Smart',  hint: 'Automatically assess actions and ask when needed' },
  { id: 'off',    label: 'Off',    hint: 'Run without approval prompts' },
];

export const isValidApprovalMode = (mode) => APPROVAL_MODES.some((m) => m.id === mode);