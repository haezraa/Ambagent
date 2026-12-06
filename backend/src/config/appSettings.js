/**
 * src/config/appSettings.js
 * -------------------------
 * Pengaturan aplikasi (engine, approval, batas langkah tool, system prompt
 * global, retensi snapshot, preferensi tampilan). Disimpan sebagai JSON di
 * `backend/data/app-settings.json` (git-ignored) — pola yang sama dengan
 * llmConfig.js. File belum ada / rusak → default aman di bawah.
 */

import fs   from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, '..', '..');

const SETTINGS_FILE = process.env.APP_SETTINGS_FILE
  || path.join(BACKEND_ROOT, 'data', 'app-settings.json');

export const ENGINE_MODES       = ['auto', 'opencode', 'native'];
export const APPROVAL_DEFAULTS  = ['smart', 'manual', 'off'];
export const RETENTION_CHOICES  = [3, 7, 14, 30];
export const CODE_FONT_SIZES    = ['compact', 'normal', 'large'];
export const MAX_GLOBAL_PROMPT_CHARS = 4000;
export const MIN_TOOL_STEPS = 5;
export const MAX_TOOL_STEPS = 100;
// Batas token keluaran (output) per respons. Model free-tier ketat (mis. Groq)
// sering menolak permintaan dengan batas yang terlalu tinggi.
export const MIN_MAX_TOKENS = 256;
export const MAX_MAX_TOKENS = 32768;

export const DEFAULT_APP_SETTINGS = {
  engineMode: 'auto',
  defaultApprovalMode: 'smart',
  maxToolSteps: 25,
  maxTokens: 4096,
  globalSystemPrompt: '',
  snapshotRetentionDays: 7,
  uiPrefs: { autoExpandThought: false, autoExpandBash: true, autoExpandDiff: false, codeFontSize: 'normal' },
};

let cache = null;

function sanitize(raw) {
  const src = (raw && typeof raw === 'object') ? raw : {};
  const ui  = (src.uiPrefs && typeof src.uiPrefs === 'object') ? src.uiPrefs : {};
  const steps = Number(src.maxToolSteps);
  const retention = Number(src.snapshotRetentionDays);
  const tokens = Number(src.maxTokens);
  return {
    engineMode: ENGINE_MODES.includes(src.engineMode) ? src.engineMode : DEFAULT_APP_SETTINGS.engineMode,
    defaultApprovalMode: APPROVAL_DEFAULTS.includes(src.defaultApprovalMode)
      ? src.defaultApprovalMode : DEFAULT_APP_SETTINGS.defaultApprovalMode,
    maxToolSteps: Number.isInteger(steps) && steps >= MIN_TOOL_STEPS && steps <= MAX_TOOL_STEPS
      ? steps : DEFAULT_APP_SETTINGS.maxToolSteps,
    maxTokens: Number.isInteger(tokens) && tokens >= MIN_MAX_TOKENS && tokens <= MAX_MAX_TOKENS
      ? tokens : DEFAULT_APP_SETTINGS.maxTokens,
    globalSystemPrompt: typeof src.globalSystemPrompt === 'string'
      ? src.globalSystemPrompt.slice(0, MAX_GLOBAL_PROMPT_CHARS) : '',
    snapshotRetentionDays: RETENTION_CHOICES.includes(retention) ? retention : DEFAULT_APP_SETTINGS.snapshotRetentionDays,
    uiPrefs: {
      autoExpandThought: typeof ui.autoExpandThought === 'boolean' ? ui.autoExpandThought : DEFAULT_APP_SETTINGS.uiPrefs.autoExpandThought,
      autoExpandBash: typeof ui.autoExpandBash === 'boolean' ? ui.autoExpandBash : DEFAULT_APP_SETTINGS.uiPrefs.autoExpandBash,
      autoExpandDiff: typeof ui.autoExpandDiff === 'boolean' ? ui.autoExpandDiff : DEFAULT_APP_SETTINGS.uiPrefs.autoExpandDiff,
      codeFontSize: CODE_FONT_SIZES.includes(ui.codeFontSize) ? ui.codeFontSize : DEFAULT_APP_SETTINGS.uiPrefs.codeFontSize,
    },
  };
}

/** Pengaturan aktif (merge file + default). Tidak pernah melempar. */
export function getAppSettings() {
  if (cache) return cache;
  let raw = null;
  try {
    raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
  } catch (_) { /* belum ada / rusak → default */ }
  cache = sanitize(raw);
  return cache;
}

/**
 * Simpan sebagian pengaturan (patch). Nilai di luar rentang ditolak dengan
 * pesan Bahasa Indonesia agar route bisa membalas 400. Kunci tak dikenal
 * diabaikan. Mengembalikan pengaturan lengkap setelah disimpan.
 */
export function saveAppSettings(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new Error('Body pengaturan harus berupa objek.');
  }
  const current = getAppSettings();
  const next = { ...current, uiPrefs: { ...current.uiPrefs } };

  if (patch.engineMode !== undefined) {
    if (!ENGINE_MODES.includes(patch.engineMode)) {
      throw new Error(`engineMode tidak valid: "${patch.engineMode}". Pilihan: ${ENGINE_MODES.join(', ')}.`);
    }
    next.engineMode = patch.engineMode;
  }
  if (patch.defaultApprovalMode !== undefined) {
    if (!APPROVAL_DEFAULTS.includes(patch.defaultApprovalMode)) {
      throw new Error(`defaultApprovalMode tidak valid: "${patch.defaultApprovalMode}". Pilihan: ${APPROVAL_DEFAULTS.join(', ')}.`);
    }
    next.defaultApprovalMode = patch.defaultApprovalMode;
  }
  if (patch.maxToolSteps !== undefined) {
    const n = Number(patch.maxToolSteps);
    if (!Number.isInteger(n) || n < MIN_TOOL_STEPS || n > MAX_TOOL_STEPS) {
      throw new Error(`maxToolSteps harus bilangan bulat ${MIN_TOOL_STEPS}–${MAX_TOOL_STEPS}.`);
    }
    next.maxToolSteps = n;
  }
  if (patch.maxTokens !== undefined) {
    const n = Number(patch.maxTokens);
    if (!Number.isInteger(n) || n < MIN_MAX_TOKENS || n > MAX_MAX_TOKENS) {
      throw new Error(`maxTokens harus bilangan bulat ${MIN_MAX_TOKENS}–${MAX_MAX_TOKENS}.`);
    }
    next.maxTokens = n;
  }
  if (patch.globalSystemPrompt !== undefined) {
    if (typeof patch.globalSystemPrompt !== 'string') {
      throw new Error('globalSystemPrompt harus berupa teks.');
    }
    if (patch.globalSystemPrompt.length > MAX_GLOBAL_PROMPT_CHARS) {
      throw new Error(`globalSystemPrompt maksimal ${MAX_GLOBAL_PROMPT_CHARS} karakter.`);
    }
    next.globalSystemPrompt = patch.globalSystemPrompt;
  }
  if (patch.snapshotRetentionDays !== undefined) {
    const n = Number(patch.snapshotRetentionDays);
    if (!RETENTION_CHOICES.includes(n)) {
      throw new Error(`snapshotRetentionDays harus salah satu dari: ${RETENTION_CHOICES.join(', ')} hari.`);
    }
    next.snapshotRetentionDays = n;
  }
  if (patch.uiPrefs !== undefined) {
    if (!patch.uiPrefs || typeof patch.uiPrefs !== 'object' || Array.isArray(patch.uiPrefs)) {
      throw new Error('uiPrefs harus berupa objek.');
    }
    for (const key of ['autoExpandThought', 'autoExpandBash', 'autoExpandDiff']) {
      if (patch.uiPrefs[key] !== undefined) {
        if (typeof patch.uiPrefs[key] !== 'boolean') throw new Error(`uiPrefs.${key} harus boolean.`);
        next.uiPrefs[key] = patch.uiPrefs[key];
      }
    }
    if (patch.uiPrefs.codeFontSize !== undefined) {
      if (!CODE_FONT_SIZES.includes(patch.uiPrefs.codeFontSize)) {
        throw new Error(`uiPrefs.codeFontSize tidak valid. Pilihan: ${CODE_FONT_SIZES.join(', ')}.`);
      }
      next.uiPrefs.codeFontSize = patch.uiPrefs.codeFontSize;
    }
  }

  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
  cache = next;
  return next;
}

/** Test hook: paksa baca ulang dari disk. */
export function resetAppSettingsCache() {
  cache = null;
}