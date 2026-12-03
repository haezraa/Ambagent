/**
 * src/routes/settings.js
 * ----------------------
 * LLM provider/model/API-key settings for the WebUI.
 *
 *   GET  /api/settings/llm       — providers, presets, active provider/model, masked keys
 *   POST /api/settings/llm       — persist provider/model/keys
 *   POST /api/settings/llm/test  — probe the selected provider + key
 *
 * Secrets never leave the backend in clear text: only masked values are returned.
 */

import express from 'express';
import path from 'path';
import { getPublicSettings, saveSettings, getProvider } from '../config/llmConfig.js';
import { testConnection, listProviderModels } from '../agent/llmClient.js';
import { invalidateOpencodeConfig } from '../agent/opencodeBridge.js';
import { getAppSettings, saveAppSettings } from '../config/appSettings.js';
import { readProjectRulesFile, writeProjectRulesFile } from '../utils/projectRules.js';
import { getSnapshotStats, cleanupSnapshots } from '../utils/snapshots.js';
import { defaultProjectRoot, resolveExistingDirectory } from '../config/projectRoot.js';
import * as q from '../db/queries.js';

export const settingsRouter = express.Router();

// ── GET /api/settings/llm ─────────────────────────────────────────────────────

settingsRouter.get('/settings/llm', (_req, res) => {
  try {
    res.json(getPublicSettings());
  } catch (err) {
    res.status(500).json({ error: `Gagal membaca pengaturan LLM: ${err.message}` });
  }
});

// ── POST /api/settings/llm ────────────────────────────────────────────────────

settingsRouter.post('/settings/llm', async (req, res) => {
  const { activeProvider, activeModel, apiKeys, baseUrls } = req.body ?? {};

  if (activeProvider !== undefined && activeProvider !== null && typeof activeProvider !== 'string') {
    return res.status(400).json({ error: 'activeProvider harus berupa string.' });
  }
  if (activeModel !== undefined && activeModel !== null && typeof activeModel !== 'string') {
    return res.status(400).json({ error: 'activeModel harus berupa string.' });
  }
  if (apiKeys !== undefined && apiKeys !== null && (typeof apiKeys !== 'object' || Array.isArray(apiKeys))) {
    return res.status(400).json({ error: 'apiKeys harus berupa object { providerId: "key" }.' });
  }
  if (baseUrls !== undefined && baseUrls !== null && (typeof baseUrls !== 'object' || Array.isArray(baseUrls))) {
    return res.status(400).json({ error: 'baseUrls harus berupa object { providerId: "https://..." }.' });
  }

  const result = saveSettings({ activeProvider, activeModel, apiKeys, baseUrls });
  if (!result.ok) {
    return res.status(result.status || 400).json({ error: result.error });
  }

  const { activeProvider: provider, activeModel: model, providers } = result.settings;

  // The next turn must use the just-saved provider/model. An OpenCode server
  // caches them at spawn time, so drop it now: the engine respawns lazily on the
  // next message with the new config instead of answering with the old provider.
  try {
    await invalidateOpencodeConfig();
  } catch (err) {
    console.warn(`[Settings] Gagal invalidasi konfigurasi OpenCode: ${err.message}`);
  }

  console.log(`[Settings] Active LLM → ${provider}/${model}`);
  res.json({ ok: true, activeProvider: provider, activeModel: model, providers });
});

// ── POST /api/settings/llm/test ───────────────────────────────────────────────

settingsRouter.post('/settings/llm/test', async (req, res) => {
  const { provider, model, apiKey, baseUrl } = req.body ?? {};

  if (provider !== undefined && provider !== null && provider !== '') {
    if (typeof provider !== 'string' || !getProvider(provider)) {
      return res.status(400).json({ ok: false, error: `Provider tidak dikenal: "${provider}".` });
    }
  }
  if (model !== undefined && model !== null && typeof model !== 'string') {
    return res.status(400).json({ ok: false, error: 'model harus berupa string.' });
  }
  if (apiKey !== undefined && apiKey !== null && typeof apiKey !== 'string') {
    return res.status(400).json({ ok: false, error: 'apiKey harus berupa string.' });
  }
  if (baseUrl !== undefined && baseUrl !== null && typeof baseUrl !== 'string') {
    return res.status(400).json({ ok: false, error: 'baseUrl harus berupa string.' });
  }

  const result = await testConnection({
    provider: provider || undefined,
    model: model || undefined,
    // Unsaved Base URL from the modal — lets the user probe a proxy before saving.
    baseUrl: baseUrl || undefined,
    // Masked value from the UI means "use the saved key" — resolveRequestConfig ignores it.
    apiKey: apiKey || undefined,
  });

  // Connection/auth/rate-limit failures are a 200 with ok:false: the request
  // itself was valid, the provider just said no. The UI renders `error`.
  res.json(result);
});

// ── GET /api/settings/llm/models ──────────────────────────────────────────────

/**
 * Ask the provider which model IDs the current API key can actually use.
 * Query: ?provider=gemini&apiKey=... (apiKey optional — saved key is used).
 *
 * This is the authoritative answer to "why does my model 404?": the IDs come
 * from the provider itself, not from a hardcoded preset list.
 */
settingsRouter.get('/settings/llm/models', async (req, res) => {
  const provider = typeof req.query.provider === 'string' ? req.query.provider.trim() : '';
  const apiKey   = typeof req.query.apiKey === 'string' ? req.query.apiKey.trim() : '';
  const baseUrl  = typeof req.query.baseUrl === 'string' ? req.query.baseUrl.trim() : '';

  if (provider && !getProvider(provider)) {
    return res.status(400).json({ ok: false, error: `Provider tidak dikenal: "${provider}".` });
  }

  const result = await listProviderModels({
    provider: provider || undefined,
    baseUrl: baseUrl || undefined,
    apiKey: apiKey || undefined,
  });

  res.json(result);
});

// ── App settings (engine, approval, tool steps, prompt, retention, UI) ───────

settingsRouter.get('/settings/app', (_req, res) => {
  res.json(getAppSettings());
});

settingsRouter.post('/settings/app', (req, res) => {
  try {
    res.json(saveAppSettings(req.body ?? {}));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── Project rules editor (AMBAGENT.md) ───────────────────────────────────────

/**
 * Resolve the workspace a rules request targets: explicit absolute
 * `workspacePath`, or the session's stored workspace via `sessionId`, or the
 * default project root. Relative paths are refused so `..` segments can never
 * aim the editor at a folder the user did not pick.
 */
async function resolveRulesWorkspace({ workspacePath, sessionId }) {
  if (workspacePath !== undefined && workspacePath !== null && workspacePath !== '') {
    if (typeof workspacePath !== 'string' || !path.isAbsolute(workspacePath)) {
      return { error: 'workspacePath harus path absolut.' };
    }
    const check = resolveExistingDirectory(workspacePath);
    if (!check.valid) return { error: check.error };
    return { root: check.resolved };
  }
  if (sessionId) {
    const session = await q.getSession(String(sessionId));
    if (!session) return { error: `Sesi tidak ditemukan: ${sessionId}` };
    if (session.project_path) {
      const check = resolveExistingDirectory(session.project_path);
      if (check.valid) return { root: check.resolved };
    }
  }
  return { root: defaultProjectRoot() };
}

settingsRouter.get('/settings/project-rules', async (req, res) => {
  try {
    const ws = await resolveRulesWorkspace({
      workspacePath: req.query.workspacePath,
      sessionId: req.query.sessionId,
    });
    if (ws.error) return res.status(400).json({ error: ws.error });
    res.json({ workspacePath: ws.root, ...readProjectRulesFile(ws.root) });
  } catch (err) {
    res.status(500).json({ error: `Gagal membaca AMBAGENT.md: ${err.message}` });
  }
});

settingsRouter.post('/settings/project-rules', async (req, res) => {
  const { workspacePath, sessionId, content } = req.body ?? {};
  try {
    const ws = await resolveRulesWorkspace({ workspacePath, sessionId });
    if (ws.error) return res.status(400).json({ error: ws.error });
    const saved = writeProjectRulesFile(ws.root, content);
    res.json({ ...saved, workspacePath: ws.root });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── Snapshot storage ─────────────────────────────────────────────────────────

settingsRouter.get('/settings/snapshots', (_req, res) => {
  try {
    res.json(getSnapshotStats());
  } catch (err) {
    res.status(500).json({ error: `Gagal membaca statistik snapshot: ${err.message}` });
  }
});

settingsRouter.post('/settings/snapshots/cleanup', (req, res) => {
  const mode = req.body?.mode ?? 'expired';
  try {
    res.json(cleanupSnapshots({ mode }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
