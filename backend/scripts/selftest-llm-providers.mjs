/**
 * scripts/selftest-llm-providers.mjs
 * ----------------------------------
 * Provider registry + Base URL persistence checks for `src/config/llmConfig.js`.
 *
 * Runs against a throw-away settings file (LLM_SETTINGS_FILE) so the real
 * backend/data/llm-settings.json is never modified.
 *
 * Run: node scripts/selftest-llm-providers.mjs
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ambagent-providers-'));
process.env.LLM_SETTINGS_FILE = path.join(dir, 'llm-settings.json');

const {
  getProviders, getProvider, getPublicSettings, saveSettings, getActiveConfig, resolveRequestConfig,
} = await import('../src/config/llmConfig.js');

const fails = [];
const check = (label, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? ' :: ' + extra : ''}`);
  if (!ok) fails.push(label);
};
const write = (obj) => fs.writeFileSync(process.env.LLM_SETTINGS_FILE, JSON.stringify(obj, null, 2));

// ── 1. Registry contents ─────────────────────────────────────────────────────
const ACTIVE = ['ollama', 'gemini', 'openrouter', 'groq', 'nvidia', 'custom'];
const REMOVED = ['github', 'cerebras', 'mistral', 'sambanova', 'nous', 'deepseek', 'openai'];
const ids = getProviders().map((p) => p.id);

check('all 6 active providers present', ACTIVE.every((id) => ids.includes(id)), ids.join(', '));
check('removed providers gone from registry', REMOVED.every((id) => !ids.includes(id)), ids.join(', '));
check('no leftover provider entry', ids.length === ACTIVE.length, String(ids.length));

// ── 2. Default base URLs match the spec ──────────────────────────────────────
const SPEC = {
  groq: 'https://api.groq.com/openai/v1',
  nvidia: 'https://integrate.api.nvidia.com/v1',
};
for (const [id, url] of Object.entries(SPEC)) {
  check(`default baseUrl ${id}`, getProvider(id).baseUrl === url, getProvider(id).baseUrl);
}
check('gemini keeps its /v1beta/openai base', getProvider('gemini').baseUrl === 'https://generativelanguage.googleapis.com/v1beta/openai', getProvider('gemini').baseUrl);
check('custom provider defaults to an empty base URL', getProvider('custom').baseUrl === '', JSON.stringify(getProvider('custom').baseUrl));
check('custom provider needs no API key', getProvider('custom').requiresKey === false && getProvider('custom').optionalKey === true);

// ── 3. Every provider exposes usable chat/models endpoints ───────────────────
for (const p of getPublicSettings().providers) {
  if (!p.baseUrl) continue;                            // custom: filled in by the user
  check(`${p.id} chat + models URL`, p.chatUrl.endsWith('/chat/completions') && p.modelsUrl.endsWith('/models'), `${p.chatUrl} | ${p.modelsUrl}`);
}

// ── 4. Resolution + unsaved Base URL override ────────────────────────────────
saveSettings({ activeProvider: 'groq', activeModel: 'llama-3.3-70b-versatile', apiKeys: { groq: 'gsk_test' } });

const groq = resolveRequestConfig({ providerId: 'groq' });
check('groq resolves with the default base', groq.ok && groq.baseUrl === SPEC.groq, groq.error || groq.baseUrl);
check('groq chat URL derived from base', groq.url === `${SPEC.groq}/chat/completions`, groq.url);
check('OpenCode modelRef shape is provider/model', `${groq.providerId}/${groq.model}` === 'groq/llama-3.3-70b-versatile');

const probed = resolveRequestConfig({ providerId: 'groq', baseUrl: 'https://proxy.local/v1' });
check('unsaved Base URL wins for test/probe', probed.ok && probed.baseUrl === 'https://proxy.local/v1', probed.error || probed.baseUrl);
check('unsaved Base URL is not persisted', getProvider('groq').baseUrl === SPEC.groq, getProvider('groq').baseUrl);

// ── 5. Base URL persistence per provider ─────────────────────────────────────
let saved = saveSettings({ baseUrls: { groq: 'https://my.proxy.local/v1/' } });
check('saveSettings accepts a Base URL override', saved.ok === true, saved.error || '');
check('override is canonicalised (no trailing slash)', getProvider('groq').baseUrl === 'https://my.proxy.local/v1', getProvider('groq').baseUrl);
check('override is written to the settings file', JSON.parse(fs.readFileSync(process.env.LLM_SETTINGS_FILE, 'utf8')).baseUrls.groq === 'https://my.proxy.local/v1');
check('public settings flag the override', getPublicSettings().providers.find((p) => p.id === 'groq').baseUrlIsCustom === true);
check('resolveRequestConfig follows the override', resolveRequestConfig({ providerId: 'groq' }).baseUrl === 'https://my.proxy.local/v1');

saved = saveSettings({ baseUrls: { groq: '' } });
check('empty string resets to the default', saved.ok === true && getProvider('groq').baseUrl === SPEC.groq, getProvider('groq').baseUrl);
check('reset clears the stored entry', !('groq' in (JSON.parse(fs.readFileSync(process.env.LLM_SETTINGS_FILE, 'utf8')).baseUrls || {})));

check('non-URL override rejected', saveSettings({ baseUrls: { groq: 'ftp://nope' } }).ok === false);
check('unknown provider in baseUrls rejected', saveSettings({ baseUrls: { nope: 'https://x.dev/v1' } }).ok === false);
check('non-string override rejected', saveSettings({ baseUrls: { groq: 42 } }).ok === false);

// ── 6. Custom provider needs a base URL, not a key ───────────────────────────
saveSettings({ activeProvider: 'custom', activeModel: 'my-model' });
const missingBase = resolveRequestConfig({ providerId: 'custom' });
check('custom without Base URL fails loudly', missingBase.ok === false && /Base URL/.test(missingBase.error), missingBase.error || '');
saveSettings({ baseUrls: { custom: 'https://vllm.local/v1' } });
const custom = resolveRequestConfig({ providerId: 'custom' });
check('custom resolves without an API key', custom.ok === true, custom.error || '');
check('custom chat URL is base + /chat/completions', custom.url === 'https://vllm.local/v1/chat/completions', custom.url);

// ── 7. Migration of a stale settings file ────────────────────────────────────
for (const stale of ['openai', 'deepseek', 'gpt-5-turbo', 'github', 'cerebras', 'mistral', 'sambanova', 'nous']) {
  write({ activeProvider: stale, activeModel: 'stub', apiKeys: { [stale]: 'sk-old' } });
  const active = getActiveConfig();
  check(`stale activeProvider "${stale}" falls back to ollama`, active.providerId === 'ollama', active.providerId);
  check(`stale provider "${stale}" still yields a usable config`, active.model.length > 0 && /\/chat\/completions$/.test(resolveRequestConfig({ providerId: active.providerId }).url || ''));
  check(`stale provider "${stale}" removed from public settings`, getPublicSettings().providers.every((p) => p.id !== stale));
}
for (const gone of ['github', 'cerebras', 'mistral', 'sambanova', 'nous']) {
  check(`saveSettings rejects removed provider "${gone}" (activeProvider)`, saveSettings({ activeProvider: gone }).ok === false);
  check(`saveSettings rejects removed provider "${gone}" (apiKeys)`, saveSettings({ apiKeys: { [gone]: 'sk-x' } }).ok === false);
  check(`saveSettings rejects removed provider "${gone}" (baseUrls)`, saveSettings({ baseUrls: { [gone]: 'https://x.dev/v1' } }).ok === false);
}
write({});
check('empty settings file handled', getActiveConfig().providerId === 'ollama' && getProvider('ollama').requiresKey === false);

// ── 8. No secrets leak through the public payload ────────────────────────────
saveSettings({ activeProvider: 'nvidia', activeModel: 'meta/llama-3.3-70b-instruct', apiKeys: { nvidia: 'nvapi-secret-value' } });
const pub = getPublicSettings();
const nv = pub.providers.find((p) => p.id === 'nvidia');
check('public settings mask the key', nv.apiKeyMasked !== 'nvapi-secret-value' && /\.\.\./.test(nv.apiKeyMasked), nv.apiKeyMasked);
check('public settings carry no raw apiKeys object', JSON.stringify(pub).includes('nvapi-secret-value') === false);
check('active provider is nvidia after save', pub.activeProvider === 'nvidia' && pub.activeModel === 'meta/llama-3.3-70b-instruct');

console.log(fails.length === 0 ? '\nALL PASS' : `\nFAILURES: ${fails.join(', ')}`);
fs.rmSync(dir, { recursive: true, force: true });
process.exit(fails.length === 0 ? 0 : 1);
