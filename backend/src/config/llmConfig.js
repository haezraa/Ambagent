/**
 * src/config/llmConfig.js
 * -----------------------
 * Provider registry + persisted LLM settings (provider, model, API keys).
 *
 * Settings live in backend/data/llm-settings.json (git-ignored) so keys never
 * end up in the repository. `.env` values are used as a fallback when the JSON
 * has no entry, which keeps existing installs working without extra setup.
 */

import fs   from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname   = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = path.resolve(__dirname, '..', '..');           // backend/
const DATA_DIR    = path.join(PROJECT_DIR, 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'llm-settings.json');

// ── Base-URL helpers ─────────────────────────────────────────────────────────

/** Turn any [OI]-compatible base into `.../v1` (without /chat/completions). */
function normalizeOpenAiBase(url, fallback) {
  const raw = (url || fallback || '').trim().replace(/\/+$/, '');
  if (!raw) return fallback;
  if (/\/chat\/completions$/i.test(raw)) return raw.replace(/\/chat\/completions$/i, '');
  if (/\/v1$/i.test(raw)) return raw;
  return `${raw}/v1`;
}

/** Providers with an explicit, non-`/v1` base (Gemini, DeepSeek) are used as-is. */
function trimBase(url, fallback) {
  const raw = (url || fallback || '').trim().replace(/\/+$/, '');
  if (!raw) return fallback;
  return /\/chat\/completions$/i.test(raw) ? raw.replace(/\/chat\/completions$/i, '') : raw;
}

/**
 * Canonical base for any provider: no trailing slash, no duplicated
 * `/chat/completions`, and Gemini's `/openai/v1` collapsed back to `/openai`
 * (that extra segment is the classic cause of an empty-body 404).
 */
export function normalizeBaseUrl(url) {
  let base = String(url || '').trim().replace(/\/+$/, '');
  base = base.replace(/(\/chat\/completions)+$/i, '');
  base = base.replace(/\/openai\/v1$/i, '/openai');
  return base.replace(/\/+$/, '');
}

/** `.../chat/completions` — exactly one suffix, whatever the base looked like. */
export function buildChatCompletionsUrl(baseUrl) {
  return `${normalizeBaseUrl(baseUrl)}/chat/completions`;
}

/** `.../models` — sibling of the chat endpoint, used for model discovery. */
export function buildModelsUrl(baseUrl) {
  return `${normalizeBaseUrl(baseUrl)}/models`;
}

// ── Provider registry ────────────────────────────────────────────────────────

/**
 * Every provider speaks the [OI]-Compatible Chat Completions API, so tools,
 * tool_calls and the Hard Intercept in agentLoop keep working unchanged.
 */
export function getProviders() {
  return [
    {
      id: 'ollama',
      label: 'Ollama (Local)',
      baseUrl: normalizeOpenAiBase(process.env.OLLAMA_BASE_URL || process.env.LLM_BASE_URL, 'http://localhost:11434/v1'),
      requiresKey: false,
      envKeys: [],
      defaultModel: process.env.MODEL_NAME || 'qwen2.5-coder:7b',
      models: [
        'qwen3.5:4b',
        'qwen2.5-coder:7b',
        'qwen2.5-coder:14b',
        'qwen2.5-coder:32b',
        'llama3.1:8b',
        'deepseek-r1:8b',
        'mistral-nemo:12b',
      ],
      note: 'Gratis & offline. Tidak butuh API key — pastikan `ollama serve` berjalan.',
    },
    {
      id: 'gemini',
      label: 'Google Gemini',
      baseUrl: trimBase(process.env.GEMINI_BASE_URL, 'https://generativelanguage.googleapis.com/v1beta/openai'),
      requiresKey: true,
      envKeys: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
      defaultModel: 'gemini-3.5-flash',
      models: [
        'gemini-3.8-flash',
        'gemini-3.7-flash',
        'gemini-3.5-flash',
        'gemini-flash-latest',
        'gemini-pro-latest',
        'gemini-2.5-flash',
      ],
      note: 'Preset bisa usang — pakai tombol "Muat model" untuk daftar ID yang benar-benar aktif untuk API key kamu.',
    },
    {
      id: 'openrouter',
      label: 'OpenRouter',
      baseUrl: trimBase(process.env.OPENROUTER_BASE_URL, 'https://openrouter.ai/api/v1'),
      requiresKey: true,
      envKeys: ['OPENROUTER_API_KEY'],
      defaultModel: 'deepseek/deepseek-chat-v3-0324:free',
      models: [
        'deepseek/deepseek-chat-v3-0324:free',
        'deepseek/deepseek-r1:free',
        'openai/gpt-oss-120b:free',
        'qwen/qwen-2.5-coder-32b-instruct:free',
        'meta-llama/llama-3.3-70b-instruct:free',
      ],
      extraHeaders: {
        'HTTP-Referer': process.env.OPENROUTER_SITE_URL || 'http://localhost:5173',
        'X-Title': 'Ambagent',
      },
      note: 'Banyak model gratis (suffix `:free`). Rate limit harian per akun.',
    },
    {
      id: 'deepseek',
      label: 'DeepSeek',
      baseUrl: trimBase(process.env.DEEPSEEK_BASE_URL, 'https://api.deepseek.com'),
      requiresKey: true,
      envKeys: ['DEEPSEEK_API_KEY'],
      defaultModel: 'deepseek-chat',
      models: ['deepseek-chat', 'deepseek-reasoner'],
      note: 'API resmi DeepSeek (berbayar, murah).',
    },
    {
      id: 'openai',
      label: '[OI]',
      baseUrl: trimBase(process.env.OPENAI_BASE_URL, 'https://api.openai.com/v1'),
      requiresKey: true,
      envKeys: ['OPENAI_API_KEY'],
      defaultModel: 'gpt-4o-mini',
      models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
      note: 'API resmi [OI] (berbayar).',
    },
  ];
}

export function getProvider(providerId) {
  return getProviders().find((p) => p.id === providerId) || null;
}

// ── Key masking ──────────────────────────────────────────────────────────────

/** "AIzaSy...8x9Q" — enough to recognise a key, never enough to use it. */
export function maskKey(key) {
  if (!key || typeof key !== 'string') return null;
  const k = key.trim();
  if (k.length === 0) return null;
  if (k.length <= 8) return '•'.repeat(Math.max(4, k.length));
  return `${k.slice(0, 4)}...${k.slice(-4)}`;
}

function isMaskedValue(value) {
  return typeof value === 'string' && (value.includes('...') || value.includes('•'));
}

// ── Persistence ──────────────────────────────────────────────────────────────

function readSettingsFile() {
  try {
    const raw = fs.readFileSync(SETTINGS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      activeProvider: typeof parsed.activeProvider === 'string' ? parsed.activeProvider : null,
      activeModel   : typeof parsed.activeModel === 'string' ? parsed.activeModel : null,
      apiKeys       : (parsed.apiKeys && typeof parsed.apiKeys === 'object') ? parsed.apiKeys : {},
    };
  } catch (_) {
    return { activeProvider: null, activeModel: null, apiKeys: {} };
  }
}

function writeSettingsFile(settings) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), { encoding: 'utf8', mode: 0o600 });
}

/** Raw key for a provider: saved file first, then env fallback. */
export function getApiKey(providerId) {
  const provider = getProvider(providerId);
  if (!provider || !provider.requiresKey) return null;

  const saved = readSettingsFile().apiKeys?.[providerId];
  if (typeof saved === 'string' && saved.trim() !== '') return saved.trim();

  for (const envKey of provider.envKeys) {
    const value = process.env[envKey];
    if (value && value.trim() !== '') return value.trim();
  }
  const generic = process.env.LLM_API_KEY;
  return generic && generic.trim() !== '' ? generic.trim() : null;
}

export function maskApiKey(providerId) {
  return maskKey(getApiKey(providerId));
}

// ── Active configuration ─────────────────────────────────────────────────────

/**
 * Active provider/model, resolved as: settings file → .env → provider default.
 * An unknown provider in the file falls back to Ollama.
 */
export function getActiveConfig() {
  const settings = readSettingsFile();
  const providers = getProviders();

  const envProvider = (process.env.LLM_PROVIDER || '').trim();
  const providerId =
    providers.find((p) => p.id === settings.activeProvider)?.id ||
    providers.find((p) => p.id === envProvider)?.id ||
    'ollama';

  const provider = getProvider(providerId);
  const model =
    (settings.activeProvider === providerId && settings.activeModel) ||
    (envProvider === providerId && process.env.MODEL_NAME) ||
    provider.defaultModel;

  return { providerId, provider, model };
}

/**
 * Full request config for llmClient (base URL, key, model, headers).
 * @param {object} [opts]
 * @param {string} [opts.providerId]   - override provider
 * @param {string} [opts.model]        - override model
 * @param {string} [opts.apiKey]       - override key (used by the test endpoint)
 */
export function resolveRequestConfig({ providerId, model, apiKey } = {}) {
  const active = getActiveConfig();
  const id = providerId || active.providerId;
  const provider = getProvider(id);

  if (!provider) {
    return { ok: false, error: `Provider tidak dikenal: "${id}".`, providerId: id };
  }

  const resolvedModel = (model || (id === active.providerId ? active.model : provider.defaultModel) || provider.defaultModel).trim();
  if (!resolvedModel) {
    return { ok: false, error: 'Nama model kosong. Pilih model atau isi nama model custom.', providerId: id, provider };
  }

  const key = apiKey !== undefined && apiKey !== null && !isMaskedValue(apiKey) && String(apiKey).trim() !== ''
    ? String(apiKey).trim()
    : getApiKey(id);

  if (provider.requiresKey && !key) {
    return {
      ok: false,
      status: 401,
      providerId: id,
      provider,
      model: resolvedModel,
      error: `API Key untuk ${provider.label} belum diisi. Tambahkan lewat menu model di header chat.`,
    };
  }

  return {
    ok: true,
    providerId: id,
    provider,
    model: resolvedModel,
    baseUrl: normalizeBaseUrl(provider.baseUrl),
    url: buildChatCompletionsUrl(provider.baseUrl),
    modelsUrl: buildModelsUrl(provider.baseUrl),
    apiKey: key,
    extraHeaders: provider.extraHeaders || {},
  };
}

// ── Public (frontend-safe) settings ──────────────────────────────────────────

export function getPublicSettings() {
  const { providerId, model } = getActiveConfig();

  return {
    activeProvider: providerId,
    activeModel: model,
    providers: getProviders().map((p) => ({
      id: p.id,
      label: p.label,
      requiresKey: p.requiresKey,
      defaultModel: p.defaultModel,
      models: p.models,
      note: p.note || null,
      chatUrl: buildChatCompletionsUrl(p.baseUrl),
      modelsUrl: buildModelsUrl(p.baseUrl),
      apiKeyMasked: p.requiresKey ? maskApiKey(p.id) : null,
      apiKeySet: p.requiresKey ? Boolean(getApiKey(p.id)) : true,
    })),
  };
}

/**
 * Persist provider/model/keys.
 * Keys are only overwritten by a new, non-masked string — the UI sends back the
 * masked value, which must never replace the real secret.
 */
export function saveSettings({ activeProvider, activeModel, apiKeys } = {}) {
  const current = readSettingsFile();
  const providers = getProviders();

  if (activeProvider !== undefined && activeProvider !== null && activeProvider !== '') {
    if (!providers.some((p) => p.id === activeProvider)) {
      return { ok: false, status: 400, error: `Provider tidak dikenal: "${activeProvider}".` };
    }
    current.activeProvider = activeProvider;
  }

  if (activeModel !== undefined && activeModel !== null) {
    const model = String(activeModel).trim();
    if (!model) {
      return { ok: false, status: 400, error: 'activeModel tidak boleh kosong.' };
    }
    current.activeModel = model;
  }

  if (apiKeys && typeof apiKeys === 'object' && !Array.isArray(apiKeys)) {
    for (const [providerId, value] of Object.entries(apiKeys)) {
      const provider = getProvider(providerId);
      if (!provider) {
        return { ok: false, status: 400, error: `Provider tidak dikenal pada apiKeys: "${providerId}".` };
      }
      if (typeof value !== 'string') continue;       // null/undefined = no change
      const trimmed = value.trim();
      if (trimmed === '' || isMaskedValue(trimmed)) continue;
      current.apiKeys[providerId] = trimmed;
    }
  }

  try {
    writeSettingsFile(current);
  } catch (err) {
    return { ok: false, status: 500, error: `Gagal menyimpan pengaturan: ${err.message}` };
  }

  return { ok: true, settings: getPublicSettings() };
}
