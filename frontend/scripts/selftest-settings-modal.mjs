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

const entry = path.join(HERE, '.settings-render-entry.jsx');
const outfile = path.join(HERE, '.settings-render-out.mjs');

fs.writeFileSync(entry, `
import { renderToStaticMarkup } from 'react-dom/server';
import SettingsModal from '../src/components/SettingsModal.jsx';
import ModelModal from '../src/components/ModelModal.jsx';
import Sidebar from '../src/components/Sidebar.jsx';
import AgentTimeline from '../src/components/AgentTimeline.jsx';

const appSettings = ${JSON.stringify(appSettings)};
const steps = ${JSON.stringify(steps)};
const noop = () => {};

export const tabs = {};
for (const t of ['providers', 'agent', 'rules', 'storage']) {
  tabs[t] = renderToStaticMarkup(
    <SettingsModal onClose={noop} appSettings={appSettings} initialTab={t} workspacePath="C:/ws/demo" />
  );
}
export const modelModal = renderToStaticMarkup(<ModelModal onClose={noop} />);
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

  const { tabs, modelModal, sidebar, timelineExpanded, timelineCollapsed } =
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
} catch (err) {
  check(`render harness failed: ${err.message}`, false);
} finally {
  fs.rmSync(entry, { force: true });
  fs.rmSync(outfile, { force: true });
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);