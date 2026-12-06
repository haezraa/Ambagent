/** Approval mode: persisted per-browser, sent with every POST /api/chat. */
export const APPROVAL_MODE_KEY = 'ambagent_approval_mode';

export const APPROVAL_MODES = [
  { id: 'manual', label: 'Manual', hint: 'Ask before actions that require approval' },
  { id: 'smart',  label: 'Smart',  hint: 'Automatically assess actions and ask when needed' },
  { id: 'off',    label: 'Off',    hint: 'Run without approval prompts' },
];

export const isValidApprovalMode = (mode) => APPROVAL_MODES.some((m) => m.id === mode);

/**
 * Default aplikasi menang atas nilai localStorage yang mungkin usang; nilai
 * tersimpan hanya dipakai selama Pengaturan belum termuat.
 */
export const resolveApprovalMode = (defaultMode, storedMode = null) => {
  if (isValidApprovalMode(defaultMode)) return defaultMode;
  return isValidApprovalMode(storedMode) ? storedMode : 'manual';
};

/**
 * Nilai pill setelah Simpan di Pengaturan atau + New Chat: selalu default
 * aplikasi, atau null bila Pengaturan belum termuat.
 */
export const syncedApprovalMode = (defaultMode) => (isValidApprovalMode(defaultMode) ? defaultMode : null);

/** Patch optimistis untuk state appSettings saat pill mengubah default. */
export const applyApprovalMode = (settings, mode) => (
  settings && isValidApprovalMode(mode) ? { ...settings, defaultApprovalMode: mode } : settings
);