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
// Overridable so self-tests can run against a throw-away settings file.
const SETTINGS_FILE = process.env.LLM_SETTINGS_FILE || path.join(DATA_DIR, 'llm-settings.json');

// ── Base-URL helpers ─────────────────────────────────────────────────────────

/** Turn any [OI]-compatible base into `.../v1` (without /chat/completions). */
function normalizeOpenAiBase(url, fallback) {
  const raw = (url || fallback || '').trim().replace(/\/+$/, '');
  if (!raw) return fallback;
  if (/\/chat\/completions$/i.test(raw)) return raw.replace(/\/chat\/completions$/i, '');
  if (/\/v1$/i.test(raw)) return raw;
  return `${raw}/v1`;
}

/** Providers with an explicit, non-`/v1` base (Gemini, GitHub Models) are used as-is. */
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
  // Gemini's OpenAI layer only: `.../v1beta/openai/v1` is the classic 404.
  // Every other host keeps its path verbatim — Groq's `/openai/v1` is correct.
  if (/^https?:\/\/generativelanguage\.googleapis\.com/i.test(base)) {
    base = base.replace(/\/openai\/v1$/i, '/openai');
  }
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
      id: 'github',
      label: 'GitHub Models',
      baseUrl: baseUrlFor('github', trimBase(process.env.GITHUB_MODELS_BASE_URL, 'https://models.inference.ai.azure.com')),
      requiresKey: true,
      envKeys: ['GITHUB_MODELS_API_KEY', 'GITHUB_TOKEN'],
      defaultModel: 'gpt-4o-mini',
      models: [
        'gpt-4o-mini',
        'gpt-4o',
        'gpt-4.1-mini',
        'Llama-3.3-70B-Instruct',
        'Mistral-large-2411',
        'DeepSeek-V3-0324',
        'Phi-4',
      ],
      note: 'Free tier dengan Personal Access Token GitHub (scope `models:read`). Struktur /models di sini berbeda dari OpenAI standar — pakai "Custom model ID" bila daftar tidak muncul.',
    },
    {
      id: 'groq',
      label: 'Groq',
      baseUrl: baseUrlFor('groq', trimBase(process.env.GROQ_BASE_URL, 'https://api.groq.com/openai/v1')),
      requiresKey: true,
      envKeys: ['GROQ_API_KEY'],
      defaultModel: 'llama-3.3-70b-versatile',
      models: [
        'llama-3.3-70b-versatile',
        'llama-3.1-8b-instant',
        'openai/gpt-oss-120b',
        'openai/gpt-oss-20b',
        'qwen/qwen3-32b',
        'moonshotai/kimi-k2-instruct',
      ],
      note: 'Free tier (rate limit harian). Model di daftar ini mendukung tool-calling.',
    },
    {
      id: 'cerebras',
      label: 'Cerebras',
      baseUrl: baseUrlFor('cerebras', trimBase(process.env.CEREBRAS_BASE_URL, 'https://api.cerebras.ai/v1')),
      requiresKey: true,
      envKeys: ['CEREBRAS_API_KEY'],
      defaultModel: 'llama-3.3-70b',
      models: ['llama-3.3-70b', 'llama3.1-8b', 'qwen-3-32b', 'qwen-3-coder-480b', 'gpt-oss-120b'],
      note: 'Free tier harian. Inferensi tercepat — model di daftar ini mendukung tool-calling.',
    },
    {
      id: 'mistral',
      label: 'Mistral AI',
      baseUrl: baseUrlFor('mistral', trimBase(process.env.MISTRAL_BASE_URL, 'https://api.mistral.ai/v1')),
      requiresKey: true,
      envKeys: ['MISTRAL_API_KEY'],
      defaultModel: 'mistral-small-latest',
      models: [
        'mistral-small-latest',
        'mistral-medium-latest',
        'mistral-large-latest',
        'codestral-latest',
        'devstral-small-latest',
        'ministral-8b-latest',
      ],
      note: 'Free tier "Experiment" (rate limit ketat). Small/Medium/Large + Codestral mendukung tool-calling.',
    },
    {
      id: 'nvidia',
      label: 'NVIDIA NIM',
      baseUrl: baseUrlFor('nvidia', trimBase(process.env.NVIDIA_BASE_URL, 'https://integrate.api.nvidia.com/v1')),
      requiresKey: true,
      envKeys: ['NVIDIA_API_KEY', 'NVIDIA_NIM_API_KEY'],
      defaultModel: 'meta/llama-3.3-70b-instruct',
      models: [
        'meta/llama-3.3-70b-instruct',
        'meta/llama-3.1-70b-instruct',
        'qwen/qwen2.5-coder-32b-instruct',
        'mistralai/mistral-small-24b-instruct',
        'openai/gpt-oss-120b',
        'deepseek-ai/deepseek-r1',
      ],
      note: 'Free kredit lewat build.nvidia.com (key `nvapi-...`). Banyak model di sini mendukung tool-calling.',
    },
    {
      id: 'sambanova',
      label: 'SambaNova Cloud',
      baseUrl: baseUrlFor('sambanova', trimBase(process.env.SAMBANOVA_BASE_URL, 'https://api.sambanova.ai/v1')),
      requiresKey: true,
      envKeys: ['SAMBANOVA_API_KEY'],
      defaultModel: 'Meta-Llama-3.3-70B-Instruct',
      models: [
        'Meta-Llama-3.3-70B-Instruct',
        'Meta-Llama-3.1-8B-Instruct',
        'DeepSeek-V3-0324',
        'Qwen3-32B',
        'gpt-oss-120b',
      ],
      note: 'Free tier (rate limit per menit). Llama/Qwen/gpt-oss di sini mendukung tool-calling.',
    },
    {
      id: 'nous',
      label: 'Nous Research',
      baseUrl: baseUrlFor('nous', trimBase(process.env.NOUS_BASE_URL, 'https://inference-api.nousresearch.com/v1')),
      requiresKey: true,
      envKeys: ['NOUS_API_KEY', 'NOUSRESEARCH_API_KEY'],
      defaultModel: 'NousResearch/Hermes-4-70B',
      models: [
        'NousResearch/Hermes-4-70B',
        'NousResearch/Hermes-4-405B',
        'Hermes-4-70B',
        'DeepHermes-3-Llama-3-8B-Preview',
      ],
      note: 'Portal Nous (free tier). Hermes 4 mendukung tool-calling.',
    },
    {
      id: 'custom',
      label: 'Custom (OpenAI-Compatible)',
      baseUrl: baseUrlFor('custom', trimBase(process.env.CUSTOM_BASE_URL, '')),
      requiresKey: false,
      optionalKey: true,
      envKeys: ['CUSTOM_API_KEY'],
      defaultModel: '',
      models: [],
      note: 'Endpoint OpenAI-compatible apa pun (vLLM, LM Studio, LiteLLM, proxy). Isi Base URL + model manual; API key opsional.',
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
      baseUrls      : (parsed.baseUrls && typeof parsed.baseUrls === 'object' && !Array.isArray(parsed.baseUrls)) ? parsed.baseUrls : {},
    };
  } catch (_) {
    return { activeProvider: null, activeModel: null, apiKeys: {}, baseUrls: {} };
  }
}

function writeSettingsFile(settings) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), { encoding: 'utf8', mode: 0o600 });
}

/** Saved per-provider Base URL overrides (`{ providerId: url }`). */
function readBaseUrlOverrides() {
  return readSettingsFile().baseUrls;
}

/** Effective base URL: saved override → env/default, always canonicalised. */
function baseUrlFor(providerId, fallback) {
  const saved = readBaseUrlOverrides()[providerId];
  return typeof saved === 'string' && saved.trim() !== '' ? normalizeBaseUrl(saved) : fallback;
}

/** Raw key for a provider: saved file first, then env fallback. */
export function getApiKey(providerId) {
  const provider = getProvider(providerId);
  if (!provider || (!provider.requiresKey && !provider.optionalKey)) return null;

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
export function resolveRequestConfig({ providerId, model, apiKey, baseUrl } = {}) {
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

  // A Base URL typed in the settings modal (not saved yet) wins over the default,
  // so "Tes Koneksi"/"Muat model" can probe a proxy before it is persisted.
  const override = baseUrl === undefined || baseUrl === null ? '' : String(baseUrl).trim();
  const base = normalizeBaseUrl(override || provider.baseUrl);
  if (!base) {
    return {
      ok: false,
      status: 400,
      providerId: id,
      provider,
      model: resolvedModel,
      error: `Base URL untuk ${provider.label} belum diisi. Isi kolom Base URL di pengaturan model.`,
    };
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
    baseUrl: base,
    url: buildChatCompletionsUrl(base),
    modelsUrl: buildModelsUrl(base),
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
      optionalKey: Boolean(p.optionalKey),
      defaultModel: p.defaultModel,
      models: p.models,
      note: p.note || null,
      chatUrl: buildChatCompletionsUrl(p.baseUrl),
      modelsUrl: buildModelsUrl(p.baseUrl),
      baseUrl: p.baseUrl,
      baseUrlIsCustom: Boolean(readBaseUrlOverrides()[p.id]),
      apiKeyMasked: (p.requiresKey || p.optionalKey) ? maskApiKey(p.id) : null,
      apiKeySet: (p.requiresKey || p.optionalKey) ? Boolean(getApiKey(p.id)) : true,
    })),
  };
}

/**
 * Persist provider/model/keys.
 * Keys are only overwritten by a new, non-masked string — the UI sends back the
 * masked value, which must never replace the real secret.
 */
export function saveSettings({ activeProvider, activeModel, apiKeys, baseUrls } = {}) {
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

  if (baseUrls && typeof baseUrls === 'object' && !Array.isArray(baseUrls)) {
    for (const [providerId, value] of Object.entries(baseUrls)) {
      const provider = getProvider(providerId);
      if (!provider) {
        return { ok: false, status: 400, error: `Provider tidak dikenal pada baseUrls: "${providerId}".` };
      }
      if (value === null || value === undefined) continue;       // no change
      if (typeof value !== 'string') {
        return { ok: false, status: 400, error: `baseUrls["${providerId}"] harus berupa string.` };
      }
      const trimmed = value.trim();
      if (trimmed === '') { delete current.baseUrls[providerId]; continue; }   // empty = back to default
      if (!/^https?:\/\//i.test(trimmed)) {
        return { ok: false, status: 400, error: `Base URL "${trimmed}" harus diawali http:// atau https://.` };
      }
      current.baseUrls[providerId] = normalizeBaseUrl(trimmed);
    }
  }

  try {
    writeSettingsFile(current);
  } catch (err) {
    return { ok: false, status: 500, error: `Gagal menyimpan pengaturan: ${err.message}` };
  }

  return { ok: true, settings: getPublicSettings() };
}
