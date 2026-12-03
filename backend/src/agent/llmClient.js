import fetch from 'node-fetch';
import crypto from 'crypto';
import fs from 'fs';
import { resolveRequestConfig } from '../config/llmConfig.js';
import { resolveUploadPath } from '../config/uploads.js';

const REQUEST_TIMEOUT_MS = parseInt(process.env.REQUEST_TIMEOUT_MS || '60000', 10);

const VISION_HINT =
  'Model aktif saat ini tidak mendukung analisis gambar. ' +
  'Silakan ganti ke model Vision seperti Gemini 3.5 Flash atau GPT-4o-mini di pengaturan model atas.';

// ── Error mapping ────────────────────────────────────────────────────────────

/**
 * Turn provider/network failures into one clear sentence the UI can show.
 * @returns {{ message: string, status: number|null, code: string }}
 */
function friendlyError({ status, providerLabel, model, url, body, err, timeoutMs }) {
  const label = providerLabel || 'provider';
  const suffix = model ? ` (model: ${model})` : '';

  if (err) {
    const code = err.code || '';
    const msg = String(err.message || '');

    if (err.name === 'AbortError' || code === 'ETIMEDOUT') {
      return {
        message: `Timeout setelah ${timeoutMs || REQUEST_TIMEOUT_MS}ms — ${label} tidak merespons${suffix}.`,
        status: null,
        code: 'timeout',
      };
    }
    if (
      code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EHOSTUNREACH' ||
      /ECONNREFUSED|ENOTFOUND|fetch failed|network/i.test(msg)
    ) {
      const local = /localhost|127\.0\.0\.1/.test(url || '');
      return {
        message: local
          ? `Connection refused — server lokal di ${url} tidak aktif. Jalankan server provider (mis. \`ollama serve\`) atau ganti provider.`
          : `Connection refused — tidak bisa menghubungi ${label} (${url}). Periksa koneksi internet.`,
        status: null,
        code: 'connection',
      };
    }
    return { message: `Gagal menghubungi ${label}: ${msg}`, status: null, code: 'network' };
  }

  const snippet = (body || '').replace(/\s+/g, ' ').slice(0, 260);

  // Some providers answer an invalid key with 400 instead of 401
  // (Google: {"error":{"code":400,"message":"Please pass a valid API key"}}).
  if ((status === 400 || status === 401 || status === 403) && /api[ _-]?key|unauthenticated|invalid.*(key|credential)|permission/i.test(snippet)) {
    return {
      message: `API Key tidak valid atau tidak punya akses ke ${label}${suffix}. Detail provider: ${snippet}`,
      status, code: 'auth',
    };
  }

  switch (status) {
    case 400:
      return {
        message: `Permintaan ditolak ${label} (400)${suffix}. Kemungkinan nama model salah atau parameter tidak didukung. Detail provider: ${snippet || '(body kosong)'}`,
        status, code: 'bad_request',
      };
    case 401:
    case 403:
      return {
        message: `401 API Key tidak valid atau tidak punya akses ke ${label}${suffix}. Detail provider: ${snippet || '(body kosong)'}`,
        status, code: 'auth',
      };
    case 402:
      return {
        message: `Kredit ${label} habis (402). Isi ulang saldo atau pakai model gratis.`,
        status, code: 'payment',
      };
    case 404:
      return {
        message:
          `404 dari ${label}${suffix}. ` +
          (snippet
            ? `Detail provider: ${snippet}`
            : 'Respons provider KOSONG — biasanya path URL salah (mis. "/chat/completions" terduplikasi atau ada "/v1" setelah "/openai"), bukan nama model.'),
        status, code: 'not_found',
      };
    case 408:
    case 504:
      return { message: `${label} timeout (${status})${suffix}. Coba lagi.`, status, code: 'timeout' };
    case 429:
      return {
        message: `429 Rate limit / kuota gratis habis di ${label}${suffix}. Tunggu sebentar atau ganti model. Detail provider: ${snippet || '(body kosong)'}`,
        status, code: 'rate_limit',
      };
    default:
      if (status >= 500) {
        return { message: `${label} sedang bermasalah (${status})${suffix}. Coba lagi nanti.`, status, code: 'server' };
      }
      return { message: `${label} mengembalikan HTTP ${status}${suffix}. ${snippet}`.trim(), status, code: 'http' };
  }
}

// ── Response normalization (cross-provider) ──────────────────────────────────

/** Providers sometimes name the replacement model in a deprecation message. */
function extractSuggestedModel(body) {
  const m = String(body || '').match(/use\s+(?:the\s+)?(?:model\s+)?(?:models\/)?([a-z0-9][\w.\-]*)/i);
  return m ? m[1] : null;
}

/** Gemini/OpenRouter may return content as null or an array of parts. */
function normalizeContent(content) {
  if (content === null || content === undefined) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : part?.text || ''))
      .join('');
  }
  return String(content);
}

/**
 * Normalize tool_calls: some providers omit `id`/`index`, or send `arguments`
 * as an already-parsed object. The agent loop always needs
 * `{ id, type, function: { name, arguments: JSON string } }`.
 */
function normalizeToolCalls(toolCalls) {
  if (!Array.isArray(toolCalls) || toolCalls.length === 0) return undefined;

  const normalized = [];
  for (const call of toolCalls) {
    if (!call || typeof call !== 'object') continue;

    const fn = call.function || call.function_call || {};
    const name = fn.name || call.name;
    if (!name) continue;

    let args = fn.arguments ?? call.arguments ?? call.parameters ?? {};
    if (typeof args === 'string') {
      try { args = JSON.parse(args); } catch { args = {}; }
    }

    normalized.push({
      id  : call.id || `call_${crypto.randomUUID()}`,
      type: 'function',
      function: {
        name,
        arguments: JSON.stringify(args ?? {}),
      },
    });
  }

  return normalized.length > 0 ? normalized : undefined;
}

// ── Payload / headers ────────────────────────────────────────────────────────

/**
 * Turn a stored user message with image metadata into multimodal content:
 *   [{ type: 'text', text }, { type: 'image_url', image_url: { url: 'data:…' } }]
 * Files are read from backend/uploads on the fly; a missing file is skipped
 * instead of crashing the request.
 */
function buildContentWithImages(message) {
  const parts = [];
  const text = typeof message.content === 'string' ? message.content.trim() : '';
  if (text) parts.push({ type: 'text', text });

  for (const image of message.images) {
    const absolute = resolveUploadPath(image?.url);
    if (!absolute) continue;
    try {
      const buffer = fs.readFileSync(absolute);
      if (buffer.length === 0) continue;
      const mimeType = image.mimeType || 'image/png';
      parts.push({
        type: 'image_url',
        image_url: { url: `data:${mimeType};base64,${buffer.toString('base64')}` },
      });
    } catch (_) {
      // File deleted or unreadable — drop the image, keep the text.
    }
  }

  const hasImage = parts.some((part) => part.type === 'image_url');
  if (!hasImage) return { content: text, hasImage: false };

  if (!parts.some((part) => part.type === 'text')) {
    parts.unshift({ type: 'text', text: 'Analisis gambar ini.' });
  }
  return { content: parts, hasImage: true };
}

function buildPayload({ model, messages, tools, maxTokens }) {
  let hadImages = false;

  const normalizedMessages = messages.map((message) => {
    if (!message || typeof message !== 'object') return message;

    const { images, ...rest } = message;
    if (message.role !== 'user' || !Array.isArray(images) || images.length === 0) {
      return rest;
    }

    const { content, hasImage } = buildContentWithImages(message);
    if (hasImage) hadImages = true;
    return { ...rest, content };
  });

  const payload = {
    model,
    messages: normalizedMessages,
    stream     : false,   // agent loop always reads the full response
    temperature: 0.1,     // lower temp → less hallucination
  };

  // Never send an empty tools array — some providers reject it.
  if (Array.isArray(tools) && tools.length > 0) {
    payload.tools = tools;
    payload.tool_choice = 'auto';
  }

  // Cap the output tokens so a strict free-tier model (e.g. Groq) does not
  // reject the request for exceeding its per-response limit.
  const cap = Number(maxTokens);
  if (Number.isInteger(cap) && cap > 0) payload.max_tokens = cap;

  return { payload, hadImages };
}

function buildHeaders(config) {
  const headers = { 'Content-Type': 'application/json' };
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
  return { ...headers, ...(config.extraHeaders || {}) };
}

// ── Main entry point ─────────────────────────────────────────────────────────

/**
 * Send a chat-completion request to the configured (or overridden) provider.
 *
 * @param {object}  options
 * @param {Array}   options.messages   - Full conversation history.
 * @param {Array}   [options.tools]    - [OI] tool-definition objects.
 * @param {string}  [options.provider] - Provider id override (ollama|gemini|...).
 * @param {string}  [options.model]    - Model override.
 * @returns {Promise<{ role: string, content: string, tool_calls?: Array }>}
 */
export async function callLLM({ messages, tools = [], provider, model, stream = false, signal, maxTokens }) {
  const config = resolveRequestConfig({ providerId: provider, model });
  if (!config.ok) {
    const err = new Error(config.error);
    err.status = config.status || 400;
    err.code = 'config';
    throw err;
  }

  const { payload, hadImages } = buildPayload({ model: config.model, messages, tools, maxTokens });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  // Bridge the caller's signal (user pressed Stop) into our own controller so
  // the in-flight provider request is cancelled immediately.
  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  console.log(`[LLM] POST ${config.url}`);

  let response;
  try {
    response = await fetch(config.url, {
      method : 'POST',
      headers: buildHeaders(config),
      body   : JSON.stringify(payload),
      signal : controller.signal,
    });
  } catch (err) {
    // A user-initiated stop is not a provider failure — surface it as such.
    if (signal?.aborted) {
      const aborted = new Error('Dibatalkan oleh pengguna.');
      aborted.code = 'aborted';
      aborted.name = 'AbortError';
      throw aborted;
    }
    const friendly = friendlyError({
      err,
      providerLabel: config.provider.label,
      model: config.model,
      url: config.url,
    });
    const error = new Error(friendly.message);
    error.status = friendly.status;
    error.code = friendly.code;
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }

  if (!response.ok) {
    let body = '';
    try { body = await response.text(); } catch (_) {}
    const friendly = friendlyError({
      status: response.status,
      providerLabel: config.provider.label,
      model: config.model,
      url: config.url,
      body,
    });

    // A vision-less model (or a provider that can't take image parts) rejects
    // the whole payload — turn that into an actionable message.
    let message = friendly.message;
    let code = friendly.code;
    if (hadImages && [400, 404, 415, 422].includes(response.status)) {
      const snippet = body.replace(/\s+/g, ' ').slice(0, 220);
      const mentionsImage = /image|vision|modalit|multimodal|media|content.?type|unsupported|payload/i.test(snippet);
      if (mentionsImage || response.status === 415 || response.status === 422) {
        message = `${VISION_HINT} Detail provider: ${snippet || '(body kosong)'}`;
        code = 'vision';
      } else {
        message = `${friendly.message} Catatan: pesan ini menyertakan gambar — ${VISION_HINT}`;
      }
    }

    const error = new Error(message);
    error.status = friendly.status;
    error.code = code;
    error.body = body.slice(0, 500);
    throw error;
  }

  let data;
  try {
    data = await response.json();
  } catch (err) {
    throw new Error(`${config.provider.label} mengembalikan respons yang bukan JSON: ${err.message}`);
  }

  if (!Array.isArray(data.choices) || data.choices.length === 0) {
    throw new Error(
      `${config.provider.label} mengembalikan respons tanpa "choices". Body: ${JSON.stringify(data).slice(0, 220)}`
    );
  }

  const message = data.choices[0].message || {};
  const content = normalizeContent(message.content);
  const toolCalls = normalizeToolCalls(message.tool_calls);

  const normalized = { role: 'assistant', content };
  if (toolCalls) normalized.tool_calls = toolCalls;

  console.log(
    `[LLM] ${config.providerId}/${config.model}`,
    '| finish_reason:', data.choices[0].finish_reason,
    '| tool_calls:', normalized.tool_calls?.length ?? 0,
    '| content length:', content.length
  );

  return normalized;
}

// ── Connection test (settings UI) ────────────────────────────────────────────

/**
 * Lightweight provider/key probe. Never throws — returns a result object.
 *
 * @returns {Promise<{ ok: boolean, provider?: string, model?: string, latencyMs?: number,
 *                     reply?: string, error?: string, status?: number|null, code?: string }>}
 */
export async function testConnection({ provider, model, apiKey, baseUrl } = {}) {
  const config = resolveRequestConfig({ providerId: provider, model, apiKey, baseUrl });
  if (!config.ok) {
    return {
      ok: false,
      provider: config.providerId || provider,
      model: config.model || model,
      error: config.error,
      status: config.status || 400,
      code: 'config',
    };
  }

  const started = Date.now();
  const controller = new AbortController();
  const testTimeoutMs = Math.min(REQUEST_TIMEOUT_MS, 30000);
  const timer = setTimeout(() => controller.abort(), testTimeoutMs);

  try {
    const response = await fetch(config.url, {
      method : 'POST',
      headers: buildHeaders(config),
      body   : JSON.stringify({
        model: config.model,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 8,
        stream: false,
        temperature: 0,
      }),
      signal : controller.signal,
    });

    const latencyMs = Date.now() - started;
    const raw = await response.text();

    if (!response.ok) {
      const friendly = friendlyError({
        status: response.status,
        providerLabel: config.provider.label,
        model: config.model,
        url: config.url,
        body: raw,
      });
      return {
        ok: false,
        provider: config.providerId,
        model: config.model,
        url: config.url,
        modelsUrl: config.modelsUrl,
        latencyMs,
        error: friendly.message,
        status: friendly.status,
        code: friendly.code,
        providerBody: raw.slice(0, 500),
        suggestedModel: extractSuggestedModel(raw),
      };
    }

    let reply = '';
    try {
      const data = JSON.parse(raw);
      reply = normalizeContent(data.choices?.[0]?.message?.content).slice(0, 80);
    } catch (_) { /* reply stays empty — connection itself succeeded */ }

    return {
      ok: true,
      provider: config.providerId,
      model: config.model,
      url: config.url,
      modelsUrl: config.modelsUrl,
      latencyMs,
      reply,
    };
  } catch (err) {
    const friendly = friendlyError({
      err,
      providerLabel: config.provider.label,
      model: config.model,
      url: config.url,
      timeoutMs: testTimeoutMs,
    });
    return {
      ok: false,
      provider: config.providerId,
      model: config.model,
      url: config.url,
      latencyMs: Date.now() - started,
      error: friendly.message,
      status: friendly.status,
      code: friendly.code,
    };
  } finally {
    clearTimeout(timer);
  }
}

// ── Model discovery ──────────────────────────────────────────────────────────

/**
 * Ask the provider which models the current API key can actually use.
 * GET <base>/models — Gemini's [OI] layer, OpenRouter, Ollama and every
 * OpenAI-compatible provider in llmConfig (Groq, NVIDIA, ...) expose
 * this sibling endpoint.
 *
 * @returns {Promise<{ ok: boolean, provider?: string, url?: string, models?: string[],
 *                     error?: string, status?: number|null, code?: string, providerBody?: string }>}
 */
export async function listProviderModels({ provider, apiKey, baseUrl } = {}) {
  const config = resolveRequestConfig({ providerId: provider, apiKey, baseUrl });
  if (!config.ok) {
    return {
      ok: false,
      provider: config.providerId || provider,
      error: config.error,
      status: config.status || 400,
      code: 'config',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(config.modelsUrl, {
      method : 'GET',
      headers: buildHeaders(config),
      signal : controller.signal,
    });

    const raw = await response.text();

    if (!response.ok) {
      const friendly = friendlyError({
        status: response.status,
        providerLabel: config.provider.label,
        model: '(daftar model)',
        url: config.modelsUrl,
        body: raw,
      });
      return {
        ok: false,
        provider: config.providerId,
        url: config.modelsUrl,
        error: friendly.message,
        status: friendly.status,
        code: friendly.code,
        providerBody: raw.slice(0, 500),
      };
    }

    let data;
    try { data = JSON.parse(raw); } catch (err) {
      return {
        ok: false,
        provider: config.providerId,
        url: config.modelsUrl,
        error: `Respons daftar model bukan JSON: ${err.message}`,
        code: 'parse',
        providerBody: raw.slice(0, 300),
      };
    }

    // [OI]/OpenRouter/Groq/Ollama → { data: [{ id }] }
    // Gemini native shape        → { models: [{ name: "models/gemini-…" }] }
    const list = Array.isArray(data.data) ? data.data
      : Array.isArray(data.models) ? data.models
      : [];

    const models = [...new Set(
      list
        .filter((m) => {
          if (!m || typeof m !== 'object') return false;
          // Gemini native entries advertise which methods they support.
          if (Array.isArray(m.supportedGenerationMethods)) {
            return m.supportedGenerationMethods.includes('generateContent');
          }
          return true;
        })
        .map((m) => String(m.id || m.name || '').replace(/^models\//, '').trim())
        .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b));

    return { ok: true, provider: config.providerId, url: config.modelsUrl, models };
  } catch (err) {
    const friendly = friendlyError({
      err,
      providerLabel: config.provider.label,
      url: config.modelsUrl,
    });
    return {
      ok: false,
      provider: config.providerId,
      url: config.modelsUrl,
      error: friendly.message,
      status: friendly.status,
      code: friendly.code,
    };
  } finally {
    clearTimeout(timer);
  }
}
