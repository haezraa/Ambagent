/**
 * scripts/selftest-settings-modal.mjs
 * -----------------------------------
 * Renders `SettingsModal` (4 tab), the `Sidebar` footer button, and the
 * uiPrefs-driven timeline defaults to static HTML (esbuild + react-dom/server,
 * no browser and no dev server), then asserts the spec'd affordances exist.
 *
 * Run: node scripts/selftest-settings-modal.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.resolve(HERE, '..');

let failures = 0;
function check(label, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
}

const appSettings = {
  engineMode: 'auto',
  defaultApprovalMode: 'smart',
  maxToolSteps: 25,
  globalSystemPrompt: '',
  snapshotRetentionDays: 7,
  uiPrefs: { autoExpandThought: false, autoExpandBash: true, codeFontSize: 'normal' },
};

const steps = [
  { type: 'thinking', content: 'rahasia-dapur-terbuka', at: 1000 },
  { type: 'tool_call', tool: 'run_terminal', args: { command: 'echo halo' }, at: 2000 },
  { type: 'tool_result', tool: 'run_terminal', result: { success: true, exitCode: 0, command: 'echo halo', stdout: 'halo-dunia', stderr: '' } },
];

const llmFixture = {
  activeProvider: 'nvidia',
  activeModel: 'meta/llama-3.1-70b-instruct',
  providers: [
    { id: 'ollama', label: 'Ollama (Local)', requiresKey: false, optionalKey: false, apiKeySet: false, baseUrl: 'http://localhost:11434/v1', models: ['qwen2.5-coder:7b'], defaultModel: 'qwen2.5-coder:7b' },
    { id: 'gemini', label: 'Google Gemini', requiresKey: true, optionalKey: false, apiKeySet: true, baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', models: ['gemini-2.0-flash'], defaultModel: 'gemini-2.0-flash' },
    { id: 'openrouter', label: 'OpenRouter', requiresKey: true, optionalKey: false, apiKeySet: true, baseUrl: 'https://openrouter.ai/api/v1', models: [], defaultModel: '' },
    { id: 'groq', label: 'Groq', requiresKey: true, optionalKey: false, apiKeySet: true, baseUrl: 'https://api.groq.com/openai/v1', models: ['llama-3.3-70b-versatile'], defaultModel: 'llama-3.3-70b-versatile' },
    { id: 'nvidia', label: 'NVIDIA NIM', requiresKey: true, optionalKey: false, apiKeySet: true, baseUrl: 'https://integrate.api.nvidia.com/v1', models: ['meta/llama-3.1-70b-instruct'], defaultModel: 'meta/llama-3.1-70b-instruct' },
    { id: 'custom', label: 'Custom (OpenAI-Compatible)', requiresKey: false, optionalKey: true, apiKeySet: false, baseUrl: '', models: [], defaultModel: '' },
  ],
};
// Model catalogue fixture: 10 ids — 3 contain "llama", 2 are ":free", 2 start with "gpt".
const modelCatalog = [
  'meta/llama-3.1-70b-instruct',
  'meta/llama-3.1-8b-instruct',
  'meta/llama-3.3-70b-versatile',
  'openai/gpt-4o',
  'openai/gpt-4o-mini',
  'anthropic/claude-3.5-sonnet',
  'google/gemini-2.0-flash',
  'qwen/qwen3-coder:free',
  'deepseek/deepseek-r1:free',
  'mistralai/mistral-nemo',
];
const entry = path.join(HERE, '.settings-render-entry.jsx');
const outfile = path.join(HERE, '.settings-render-out.mjs');

fs.writeFileSync(entry, `
import { renderToStaticMarkup } from 'react-dom/server';
import SettingsModal from '../src/components/SettingsModal.jsx';
import ModelModal, { LlmProviderPanel } from '../src/components/ModelModal.jsx';
import ProviderIcon, { LOGO_EXTS, logoSrc } from '../src/components/ProviderIcon.jsx';
import InputBox from '../src/components/InputBox.jsx';
import Sidebar from '../src/components/Sidebar.jsx';
import AgentTimeline from '../src/components/AgentTimeline.jsx';
import ModelSelect, { CUSTOM_MODEL_OPTION, buildModelOptions, filterModels, modelsSignature, normalizeModels } from '../src/components/ModelSelect.jsx';

const appSettings = ${JSON.stringify(appSettings)};
const steps = ${JSON.stringify(steps)};
const llmFixture = ${JSON.stringify(llmFixture)};
const modelCatalog = ${JSON.stringify(modelCatalog)};
const noop = () => {};

export const tabs = {};
for (const t of ['providers', 'agent', 'rules', 'storage']) {
  tabs[t] = renderToStaticMarkup(
    <SettingsModal onClose={noop} appSettings={appSettings} llmSettings={llmFixture} initialTab={t} workspacePath="C:/ws/demo" />
  );
}
export const modelModal = renderToStaticMarkup(<ModelModal onClose={noop} initialSettings={llmFixture} />);
export const providerPanel = renderToStaticMarkup(<LlmProviderPanel initialSettings={llmFixture} />);
export const modelSelectClosed = renderToStaticMarkup(
  <ModelSelect models={modelCatalog} value="meta/llama-3.1-70b-instruct" onChange={noop} />
);
export const modelSelectFiltered = renderToStaticMarkup(
  <ModelSelect models={modelCatalog} value="meta/llama-3.1-70b-instruct" onChange={noop} initialOpen initialQuery="llama" />
);
export const modelSelectNoMatch = renderToStaticMarkup(
  <ModelSelect models={modelCatalog} value="" onChange={noop} initialOpen initialQuery="zzz" />
);
export const modelSelectCustom = renderToStaticMarkup(
  <ModelSelect models={modelCatalog} value="" onChange={noop} isCustomMode onSelectCustomMode={noop} initialOpen />
);
export const modelSelectObjects = renderToStaticMarkup(
  <ModelSelect models={[{ id: 'gpt-4o', label: 'GPT-4o' }, { id: 'gpt-4o-mini', label: 'GPT-4o mini' }]} value="gpt-4o-mini" onChange={noop} />
);
export const modelSelectDisabled = renderToStaticMarkup(
  <ModelSelect models={modelCatalog} value="" onChange={noop} disabled />
);
export const modelHelpers = { CUSTOM_MODEL_OPTION, buildModelOptions, filterModels, modelsSignature, normalizeModels };
export const modelCatalogList = modelCatalog;
export const icons = {};
for (const id of ['ollama', 'gemini', 'openrouter', 'groq', 'nvidia', 'custom', 'unknown-id']) {
  icons[id] = renderToStaticMarkup(<ProviderIcon providerId={id} size={20} />);
}
// Browser-mode renders: stub window so ProviderIcon emits <img> candidates.
export const browserIcons = {};
export const stages = {};
globalThis.window = {};
for (const id of ['ollama', 'gemini', 'openrouter', 'groq', 'nvidia', 'custom']) {
  browserIcons[id] = renderToStaticMarkup(<ProviderIcon providerId={id} size={20} />);
}
stages.png = renderToStaticMarkup(<ProviderIcon providerId="groq" size={20} initialIdx={1} />);
stages.webp = renderToStaticMarkup(<ProviderIcon providerId="nvidia" size={20} initialIdx={2} />);
stages.exhausted = renderToStaticMarkup(<ProviderIcon providerId="ollama" size={20} initialIdx={3} />);
delete globalThis.window;
export const logoExts = LOGO_EXTS;
export const logoSrcSamples = [logoSrc('groq', 0), logoSrc('groq', 1), logoSrc('groq', 2)];
export const inputBox = renderToStaticMarkup(
  <InputBox onSend={noop} onStop={noop} isLoading={false} activeProvider="nvidia"
    activeModel="meta/llama-3.1-70b-instruct" modelLabel="NVIDIA NIM · llama-3.1-70b"
    onOpenModelSettings={noop} approvalMode="smart" onApprovalModeChange={noop} />
);
export const sidebar = renderToStaticMarkup(
  <Sidebar sessions={[]} activeId={null} onNewChat={noop} onSelectSession={noop}
    onRenameSession={noop} onTogglePin={noop} onDeleteSession={noop}
    onSearchSessions={noop} onCollapse={noop} onOpenSettings={noop} />
);
export const timelineExpanded = renderToStaticMarkup(
  <AgentTimeline steps={steps} diffs={[]} createdAt={1700000000000}
    uiPrefs={{ autoExpandThought: true, autoExpandBash: true, codeFontSize: 'normal' }} />
);
export const timelineCollapsed = renderToStaticMarkup(
  <AgentTimeline steps={steps} diffs={[]} createdAt={1700000000000}
    uiPrefs={{ autoExpandThought: false, autoExpandBash: false, codeFontSize: 'normal' }} />
);
`);

try {
  await esbuild.build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react-dom/server'],
    logLevel: 'warning',
  });

  const { tabs, modelModal, providerPanel, icons, browserIcons, stages, logoExts, logoSrcSamples, inputBox, sidebar, timelineExpanded, timelineCollapsed,
    modelSelectClosed, modelSelectFiltered, modelSelectNoMatch, modelSelectCustom, modelSelectObjects, modelSelectDisabled, modelHelpers, modelCatalogList } =
    await import(pathToFileURL(outfile).href);

  // ── Modal shell + 4 tab navigation ─────────────────────────────────────────
  const p = tabs.providers;
  check('modal: dialog role + title', p.includes('role="dialog"') && p.includes('>Pengaturan<'));
  check('modal: close button', p.includes('aria-label="Tutup"'));
  check('modal: max-width 780px', p.includes('max-width:780px'));
  for (const label of ['Providers &amp; API', 'Agent &amp; Engine', 'Project Rules', 'Storage &amp; Tampilan']) {
    check(`modal: tab "${label}"`, p.includes(label));
  }
  check('modal: tablist roles', p.includes('role="tablist"') && (p.match(/role="tab"/g) || []).length === 4);
  check('tab providers: selected by default', p.includes('aria-selected="true"'));

  // ── Tab 2: Agent & Engine ──────────────────────────────────────────────────
  const a = tabs.agent;
  check('agent: engine options', a.includes('Auto — OpenCode + Native Fallback') && a.includes('OpenCode Only') && a.includes('Native Engine Only'));
  check('agent: approval options', a.includes('>Smart') && a.includes('>Manual') && a.includes('>Off'));
  check('agent: maxToolSteps slider 5–100', a.includes('type="range"') && a.includes('min="5"') && a.includes('max="100"'));
  check('agent: global prompt + counter', a.includes('Global System Prompt') && a.includes('0 / 4000') && /[mM]ax[lL]ength="4000"/.test(a));
  check('agent: save button', a.includes('Simpan Pengaturan'));

  // ── Tab 3: Project Rules (SSR = loading state, fetch happens in effect) ───
  const r = tabs.rules;
  check('rules: loads via effect (SSR loading state)', r.includes('Memuat aturan project'));

  // ── Tab 4: Storage & Tampilan ──────────────────────────────────────────────
  const s = tabs.storage;
  check('storage: snapshot stats block', s.includes('Snapshot Backup') && s.includes('file snapshot') && s.includes('total ukuran'));
  check('storage: retention options', ['3 hari', '7 hari', '14 hari', '30 hari'].every((x) => s.includes(x)));
  check('storage: cleanup button + modes', s.includes('Bersihkan Snapshot Sekarang') && s.includes('Hanya yang kedaluwarsa') && s.includes('Semua snapshot'));
  check('storage: thought/bash toggles', s.includes('Expand blok Thought') && s.includes('Expand output Bash') && s.includes('role="switch"'));
  check('storage: bash toggle on by default', s.includes('aria-checked="true"'));
  check('storage: font size options', ['Compact', 'Normal', 'Large'].every((x) => s.includes(x)));
  check('storage: shortcuts', ['Ctrl+K', 'Ctrl+Enter', 'Esc'].every((x) => s.includes(x)) && s.includes('Sebut file workspace'));
  check('storage: wipe history two-step button', s.includes('Hapus Semua Riwayat Chat'));

  // ── ModelModal regression: shell + shared panel still one component ───────
  check('ModelModal still renders after extraction', modelModal.includes('role="dialog"') && modelModal.includes('aria-label="Tutup"'));

  // ── Provider grid: 6 active providers, logo slot left of the text block ────
  const labels = ['Ollama (Local)', 'Google Gemini', 'OpenRouter', 'Groq', 'NVIDIA NIM', 'Custom (OpenAI-Compatible)'];
  check('panel: exactly the 6 active providers', labels.every((l) => providerPanel.includes(l)) && (providerPanel.match(/API key tersimpan|butuh API key|tanpa API key|key opsional|key tersimpan \(opsional\)/g) || []).length === 6);
  check('panel: removed providers absent', !['GitHub Models', 'Cerebras', 'Mistral AI', 'SambaNova', 'Nous Research'].some((l) => providerPanel.includes(l)));
  check('panel: icon left of text (row flex, centered, gap 10)', providerPanel.includes('align-items:center') && providerPanel.includes('gap:10px'));
  check('panel: symmetric auto-fit grid (3 cols on desktop)', providerPanel.includes('minmax(150px, 1fr)'));

  // ── Logo slots: SSR placeholder + svg→png→webp fallback chain ──────────────
  const SLOT = ['border:1px dashed rgba(255, 255, 255, 0.16)', 'background:rgba(255, 255, 255, 0.03)', 'border-radius:6px', 'flex-shrink:0', 'aria-hidden="true"'];
  const isSlot = (html, px) => SLOT.every((m) => html.includes(m)) && html.includes(`width:${px}px`) && html.includes(`height:${px}px`) && !html.includes('<img') && !html.includes('<svg');
  for (const id of [...Object.keys(icons)]) {
    check(`SSR ${id}: tidy empty slot, no img/svg`, isSlot(icons[id], 20));
  }
  check('panel: logo slots render without assets', providerPanel.includes('border:1px dashed rgba(255, 255, 255, 0.16)'));
  check('settings tab providers: logo slots present', tabs.providers.includes('border:1px dashed rgba(255, 255, 255, 0.16)'));
  check('ModelModal: logo slots present', modelModal.includes('border:1px dashed rgba(255, 255, 255, 0.16)'));
  check('fallback order is svg, png, webp', logoExts.join(',') === 'svg,png,webp' && logoSrcSamples.join('|') === '/logos/groq.svg|/logos/groq.png|/logos/groq.webp');
  for (const id of Object.keys(browserIcons)) {
    check(`browser ${id}: first candidate /logos/${id}.svg`, browserIcons[id].includes(`<img src="/logos/${id}.svg"`) && browserIcons[id].includes('object-fit:contain') && browserIcons[id].includes('border-radius:4px') && browserIcons[id].includes('width:20px') && browserIcons[id].includes('height:20px'));
  }
  check('fallback stage 2 tries png', stages.png.includes('<img src="/logos/groq.png"'));
  check('fallback stage 3 tries webp', stages.webp.includes('<img src="/logos/nvidia.webp"'));
  check('all candidates exhausted: back to empty slot', isSlot(stages.exhausted, 20));
  check('chat pill: 14px logo slot left of label', inputBox.includes('width:14px') && inputBox.includes('height:14px') && inputBox.includes('border:1px dashed rgba(255, 255, 255, 0.16)') && inputBox.includes('NVIDIA NIM · llama-3.1-70b'));

  // ── Sidebar footer ─────────────────────────────────────────────────────────
  check('sidebar: Pengaturan button', sidebar.includes('aria-label="Pengaturan"') && sidebar.includes('>Pengaturan<'));
  check('sidebar: gear icon 15x15', sidebar.includes('width="15" height="15"'));
  check('sidebar: footer sticks to bottom', sidebar.includes('margin-top:auto'));
  check('sidebar: subtle top divider', sidebar.includes('border-top:1px solid rgba(255,255,255,0.08)'));

  // ── uiPrefs drive timeline default expansion ───────────────────────────────
  check('timeline: thought expanded when pref on', timelineExpanded.includes('rahasia-dapur-terbuka'));
  check('timeline: bash expanded when pref on', timelineExpanded.includes('halo-dunia') && !timelineExpanded.includes('max-height:5.6em'));
  check('timeline: thought collapsed when pref off', !timelineCollapsed.includes('rahasia-dapur-terbuka'));
  check('timeline: bash clipped when pref off', timelineCollapsed.includes('max-height:5.6em'));

  // ── ModelSelect: searchable combobox replaces the native <select> ──────────
  const plain = (h) => h.replace(/<!--.*?-->/g, '');
  const countOf = (h, re) => (h.match(re) || []).length;
  const CUSTOM_LABEL = 'Custom model ID\u2026';

  // Closed trigger.
  const cs = modelSelectClosed;
  check('combobox: no native <select>, button trigger', !cs.includes('<select') && cs.includes('data-model-select="true"')
    && cs.includes('aria-haspopup="listbox"') && cs.includes('aria-expanded="false"'));
  check('combobox: dark trigger surface', cs.includes('background:#141416')
    && cs.includes('border:1px solid rgba(255,255,255,0.12)') && cs.includes('border-radius:8px'));
  check('combobox: active model on the left, ellipsis', cs.includes('>meta/llama-3.1-70b-instruct<')
    && cs.includes('text-overflow:ellipsis') && cs.includes('white-space:nowrap'));
  check('combobox: chevron on the right', cs.includes('<polyline points="6 9 12 15 18 9"'));
  check('combobox: closed → no search input, no panel', !cs.includes('Cari model (mis. gpt')
    && !cs.includes('data-model-select-panel="true"'));

  // Open panel, query "llama" → 3 of 10 models.
  const fs2 = modelSelectFiltered;
  check('combobox open: floating panel above the modal', fs2.includes('z-index:1400') && fs2.includes('background:#18181b')
    && fs2.includes('border:1px solid rgba(255,255,255,0.14)') && fs2.includes('max-height:280px'));
  check('combobox open: trigger border lights up', fs2.includes('border:1px solid rgba(255,255,255,0.28)')
    && fs2.includes('aria-expanded="true"'));
  check('combobox open: sticky search + spec placeholder', fs2.includes('position:sticky')
    && fs2.includes('Cari model (mis. gpt, claude, llama, :free)...') && fs2.includes('aria-label="Cari model"'));
  check('combobox open: clear-search button', fs2.includes('aria-label="Hapus pencarian"') && fs2.includes('\u00d7'));
  check('combobox open: result count from the fixture', plain(fs2).includes('3 dari 10 model'),
    (plain(fs2).match(/\d+ dari \d+ model/) || [''])[0]);
  check('combobox open: only matching rows rendered', plain(fs2).includes('meta/llama-3.1-8b-instruct')
    && !plain(fs2).includes('openai/gpt-4o') && !plain(fs2).includes('mistralai/mistral-nemo'));
  check('combobox open: 3 matches + "use typed" + custom = 5 rows', countOf(fs2, /role="option"/g) === 5,
    String(countOf(fs2, /role="option"/g)));
  check('combobox open: selected row marked exactly once', countOf(fs2, /aria-selected="true"/g) === 1);
  check('combobox open: custom model row always offered', plain(fs2).includes(CUSTOM_LABEL));
  check('combobox open: "use what I typed" row', plain(fs2).includes('Gunakan &quot;llama&quot;'));
  check('combobox open: manual rows tagged', countOf(fs2, />manual</g) === 2, String(countOf(fs2, />manual</g)));

  // No match → the typed text is still selectable.
  const nm = plain(modelSelectNoMatch);
  check('combobox no match: 0 of N + typed text + custom', nm.includes('0 dari 10 model')
    && nm.includes('Gunakan &quot;zzz&quot;') && nm.includes(CUSTOM_LABEL));
  check('combobox no match: no empty-state dead end', !nm.includes('Tidak ada model cocok'));

  // Custom mode.
  const cm = plain(modelSelectCustom);
  check('combobox custom mode: trigger shows the custom label', cm.includes(CUSTOM_LABEL));
  check('combobox custom mode: custom row is the selected one', countOf(modelSelectCustom, /aria-selected="true"/g) === 1);
  check('combobox custom mode: all 10 models + custom, no count line', countOf(modelSelectCustom, /role="option"/g) === 11,
    String(countOf(modelSelectCustom, /role="option"/g)));
  check('combobox custom mode: no clear button on an empty query', !modelSelectCustom.includes('aria-label="Hapus pencarian"'));

  // { id, label } models and the disabled state.
  check('combobox: {id,label} shows the label', plain(modelSelectObjects).includes('>GPT-4o mini<')
    && modelSelectObjects.includes('title="gpt-4o-mini"'));
  check('combobox: disabled prop disables the trigger', modelSelectDisabled.includes('disabled=""')
    && modelSelectDisabled.includes('opacity:0.45'));

  // Pure helpers behind the filtering.
  const H = modelHelpers;
  const norm = H.normalizeModels(modelCatalogList);
  check('filter: case-insensitive substring', H.filterModels(norm, 'LLAMA').length === 3
    && H.filterModels(norm, 'lLaMa').length === 3 && H.filterModels(norm, 'llama').length === 3);
  check('filter: matches the :free suffix', H.filterModels(norm, ':free').length === 2);
  check('filter: blank query keeps everything', H.filterModels(norm, '   ').length === 10);
  check('filter: unknown query → empty', H.filterModels(norm, 'zzz').length === 0);
  check('filter: raw string lists are accepted too', H.filterModels(modelCatalogList, 'claude').length === 1
    && H.buildModelOptions(modelCatalogList, 'claude').items[0].id === 'anthropic/claude-3.5-sonnet');
  check('options: custom row is always last', (() => {
    const { items } = H.buildModelOptions(norm, 'gpt');
    return items[0].kind === 'model' && items[items.length - 1].kind === 'custom';
  })());
  check('options: exact typed id adds no duplicate row', (() => {
    const { items } = H.buildModelOptions(norm, 'openai/gpt-4o');
    return items.filter((i) => i.kind === 'use-query').length === 0;
  })());
  check('options: unknown typed text becomes a selectable row', (() => {
    const { items } = H.buildModelOptions(norm, 'acme/new-model');
    return items.some((i) => i.kind === 'use-query' && i.id === 'acme/new-model');
  })());
  check('normalize: strings + objects unify, dupes and blanks dropped',
    JSON.stringify(H.normalizeModels(['a', { id: 'b', label: 'B' }, 'a', null, { label: 'no id' }]))
      === JSON.stringify([{ id: 'a', label: 'a' }, { id: 'b', label: 'B' }]));
  check('signature: stable for the same ids, changes with the list',
    H.modelsSignature(modelCatalogList) === H.modelsSignature([...modelCatalogList])
      && H.modelsSignature(modelCatalogList) !== H.modelsSignature(modelCatalogList.slice(1)));
  check('sentinel: custom value shared with the panel', H.CUSTOM_MODEL_OPTION === '__custom__');

  // Panel wiring (ModelModal + the settings tab share LlmProviderPanel).
  check('panel: native <select> replaced by the combobox', !providerPanel.includes('<select')
    && providerPanel.includes('data-model-select="true"') && providerPanel.includes('Muat model'));
  check('panel: trigger shows the active model', providerPanel.includes('>meta/llama-3.1-70b-instruct<'));
  check('panel: settings tab renders the combobox too', tabs.providers.includes('data-model-select="true"'));

  const modelSelectSrc = fs.readFileSync(path.join(FRONTEND, 'src/components/ModelSelect.jsx'), 'utf8');
  const panelSrc = fs.readFileSync(path.join(FRONTEND, 'src/components/ModelModal.jsx'), 'utf8');
  check('reset: a new model list clears the query and closes the panel',
    /if \(sig !== signature\)/.test(modelSelectSrc) && /setQuery\(''\)/.test(modelSelectSrc) && /setOpen\(false\)/.test(modelSelectSrc));
  check('reset: switching provider card remounts the combobox',
    /key=\{providerId/.test(panelSrc) && /models=\{modelOptions\}/.test(panelSrc));
  check('keyboard: ArrowDown/ArrowUp/Enter/Escape handled', ['ArrowDown', 'ArrowUp', 'Enter', 'Escape']
    .every((k) => modelSelectSrc.includes(`e.key === '${k}'`)));
  check('keyboard: Esc stops before the parent modal', /e\.stopPropagation\(\)/.test(modelSelectSrc));
  check('interaction: mousedown outside closes the panel', /document\.addEventListener\('mousedown'/.test(modelSelectSrc));
  check('interaction: search autofocus on open', /if \(open\) inputRef\.current\?\.focus\(\)/.test(modelSelectSrc));
} catch (err) {
  check(`render harness failed: ${err.message}`, false);
} finally {
  fs.rmSync(entry, { force: true });
  fs.rmSync(outfile, { force: true });
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);