import React, { useCallback, useEffect, useState } from 'react';
import { LlmProviderPanel } from './ModelModal.jsx';
import CustomSelect from './CustomSelect.jsx';

// ── Icons (SVG inline, same style as the rest of the app) ────────────────────
export const IconGear = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3"/>
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
  </svg>
);
const IconClose = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
);
const IconCheck = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12"/>
  </svg>
);
const IconTrash = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
  </svg>
);
const IconBroom = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M19.4 4.6 14 10"/><path d="M12 8 4.6 15.4a2 2 0 0 0 0 2.8l1.2 1.2a2 2 0 0 0 2.8 0L16 12"/><path d="m8 16 2 2"/>
  </svg>
);

// ── Styles (Dark Monochrome, same tokens as ModelModal) ──────────────────────
const S = {
  backdrop: {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(4px)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
    padding: '20px', animation: 'backdropFadeIn 0.2s ease-out',
  },
  card: {
    background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '16px',
    padding: '22px 24px', maxWidth: '780px', width: '100%', maxHeight: '88vh',
    display: 'flex', flexDirection: 'column', boxShadow: '0 20px 60px rgba(0,0,0,0.6)',
    animation: 'cardSlideIn 0.25s ease-out',
  },
  headerRow: { display: 'flex', alignItems: 'flex-start', gap: '12px', marginBottom: '14px' },
  headerIcon: {
    width: '34px', height: '34px', borderRadius: '10px', flexShrink: 0,
    background: 'rgba(255,255,255,0.07)', color: 'var(--text-primary)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  titleBlock: { flex: 1, minWidth: 0 },
  title: { fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' },
  subtitle: { fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px', lineHeight: 1.5 },
  closeBtn: {
    background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer',
    padding: '6px', borderRadius: '8px', display: 'flex', alignItems: 'center', flexShrink: 0,
  },
  divider: { border: 'none', borderTop: '1px solid var(--border)', margin: '0 0 14px' },
  tabs: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '16px' },
  tab: {
    background: 'transparent', border: '1px solid var(--border)', borderRadius: '8px',
    padding: '7px 12px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)',
    cursor: 'pointer', fontFamily: 'inherit',
  },
  tabActive: { background: 'rgba(255,255,255,0.07)', borderColor: 'var(--accent)', color: 'var(--text-primary)' },
  body: { overflowY: 'auto', paddingRight: '2px', minHeight: '280px' },
  sectionTitle: {
    fontSize: '11px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase',
    color: 'var(--text-muted)', margin: '18px 0 8px',
  },
  label: { fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', margin: '12px 0 6px' },
  hint: { fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '6px', lineHeight: 1.5 },
  row: { display: 'flex', gap: '8px', alignItems: 'center' },
  input: {
    flex: 1, minWidth: 0, background: 'rgba(0,0,0,0.35)', border: '1px solid var(--border)',
    borderRadius: '8px', padding: '9px 12px', color: 'var(--text-primary)',
    fontFamily: 'inherit', fontSize: '12.5px', outline: 'none',
  },
  textarea: {
    width: '100%', boxSizing: 'border-box', background: 'rgba(0,0,0,0.35)',
    border: '1px solid var(--border)', borderRadius: '8px', padding: '10px 12px',
    color: 'var(--text-primary)', fontSize: '12.5px', lineHeight: 1.6, outline: 'none',
    resize: 'vertical', minHeight: '120px',
  },
  mono: { fontFamily: 'var(--font-mono)', fontSize: '12px' },
  btnBase: {
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
    borderRadius: '8px', padding: '9px 16px', fontSize: '13px', fontWeight: 600,
    cursor: 'pointer', fontFamily: 'inherit', border: '1px solid transparent', flexShrink: 0,
  },
  btnGhost: { background: 'transparent', border: '1px solid var(--border)', color: 'var(--text-primary)' },
  btnPrimary: { background: 'var(--accent)', border: '1px solid var(--accent)', color: 'var(--on-accent)' },
  btnDanger: { background: 'transparent', border: '1px solid rgba(239,68,68,0.5)', color: 'var(--danger)' },
  btnDisabled: { opacity: 0.45, cursor: 'not-allowed' },
  notice: { marginTop: '12px', borderRadius: '8px', padding: '9px 12px', fontSize: '12.5px', lineHeight: 1.55, wordBreak: 'break-word' },
  ok: { background: 'rgba(63,185,80,0.10)', border: '1px solid rgba(63,185,80,0.4)', color: 'var(--success)' },
  err: { background: 'rgba(239,68,68,0.09)', border: '1px solid rgba(239,68,68,0.35)', color: 'var(--danger)' },
  badge: {
    display: 'inline-flex', alignItems: 'center', gap: '5px', borderRadius: '6px',
    padding: '3px 8px', fontSize: '11px', fontWeight: 600,
    background: 'rgba(255,255,255,0.06)', border: '1px solid var(--border)', color: 'var(--text-muted)',
  },
  toggleRow: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
    padding: '9px 0', borderBottom: '1px solid rgba(255,255,255,0.05)',
  },
  toggleLabel: { fontSize: '12.5px', color: 'var(--text-primary)' },
  switch: {
    width: '34px', height: '19px', borderRadius: '10px', border: '1px solid var(--border)',
    background: 'rgba(0,0,0,0.35)', position: 'relative', cursor: 'pointer', flexShrink: 0,
    padding: 0, transition: 'background 0.15s',
  },
  switchOn: { background: 'var(--accent)', borderColor: 'var(--accent)' },
  knob: {
    position: 'absolute', top: '2px', left: '2px', width: '13px', height: '13px',
    borderRadius: '50%', background: 'var(--text-muted)', transition: 'left 0.15s, background 0.15s',
  },
  knobOn: { left: '17px', background: 'var(--on-accent)' },
  kbd: {
    fontFamily: 'var(--font-mono)', fontSize: '11px', background: 'rgba(255,255,255,0.07)',
    border: '1px solid var(--border)', borderRadius: '5px', padding: '2px 6px',
    color: 'var(--text-primary)', whiteSpace: 'nowrap',
  },
  shortcutRow: { display: 'flex', alignItems: 'center', gap: '10px', padding: '6px 0', fontSize: '12px', color: 'var(--text-muted)' },
  statBox: {
    display: 'flex', gap: '18px', flexWrap: 'wrap', background: 'rgba(0,0,0,0.22)',
    border: '1px solid var(--border)', borderRadius: '8px', padding: '10px 14px',
  },
  statValue: { fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' },
  statLabel: { fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' },
};

const TABS = [
  { id: 'providers', label: 'Providers & API' },
  { id: 'agent',     label: 'Agent & Engine' },
  { id: 'rules',     label: 'Project Rules' },
  { id: 'storage',   label: 'Storage & Tampilan' },
];

const ENGINE_OPTIONS = [
  {
    value: 'auto', label: 'Auto — Ambagent Engine + Native Fallback',
    description: 'Ambagent Engine dulu, otomatis pindah ke native bila gagal.',
  },
  {
    value: 'opencode', label: 'Ambagent Engine Only',
    description: 'Tidak pernah fallback diam-diam ke native.',
  },
  { value: 'native',   label: 'Native Engine Only' },
];
const APPROVAL_OPTIONS = [
  { value: 'smart',  label: 'Smart — hanya aksi berisiko yang butuh persetujuan' },
  { value: 'manual', label: 'Manual — semua aksi tulis/terminal butuh persetujuan' },
  { value: 'off',    label: 'Off — agent berjalan tanpa dialog persetujuan' },
];
const RETENTION_OPTIONS = [3, 7, 14, 30];
const FONT_OPTIONS = [
  { value: 'compact', label: 'Compact', description: 'Lebih banyak kode per layar' },
  { value: 'normal',  label: 'Normal' },
  { value: 'large',   label: 'Large',   description: 'Teks kode lebih mudah dibaca' },
];
const CLEANUP_OPTIONS = [
  { value: 'expired', label: 'Hanya yang kedaluwarsa', description: 'Sesuai umur auto-cleanup' },
  { value: 'all',     label: 'Semua snapshot',        description: 'Termasuk backup terbaru' },
];

const RULES_TEMPLATE = `# AMBAGENT.md — Aturan Project

## Konteks
<!-- Jelaskan singkat project ini: tujuan, stack, struktur penting. -->

## Aturan untuk Agent
- Jawab dalam Bahasa Indonesia.
- Jangan mengubah file di luar folder yang diminta.
- Jalankan tes setelah mengubah kode.

## Catatan
<!-- Hal lain yang harus selalu diingat agent. -->
`;

function formatBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = n; let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

async function postAppSettings(patch) {
  const r = await fetch('/api/settings/app', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

function Notice({ result }) {
  if (!result) return null;
  return <div style={{ ...S.notice, ...(result.ok ? S.ok : S.err) }}>{result.text}</div>;
}

function Toggle({ checked, onChange, label, hint }) {
  return (
    <div style={S.toggleRow}>
      <div>
        <div style={S.toggleLabel}>{label}</div>
        {hint && <div style={{ ...S.hint, marginTop: '2px' }}>{hint}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        style={{ ...S.switch, ...(checked ? S.switchOn : {}) }}
        onClick={() => onChange(!checked)}
      >
        <span style={{ ...S.knob, ...(checked ? S.knobOn : {}) }} />
      </button>
    </div>
  );
}

// ── Tab 2: Agent & Engine ─────────────────────────────────────────────────────
export function AgentEngineTab({ appSettings, onSaved }) {
  const [engineMode, setEngineMode]   = useState(appSettings?.engineMode ?? 'auto');
  const [approval, setApproval]       = useState(appSettings?.defaultApprovalMode ?? 'smart');
  const [steps, setSteps]             = useState(appSettings?.maxToolSteps ?? 25);
  const [tokens, setTokens]           = useState(appSettings?.maxTokens ?? 4096);
  const [prompt, setPrompt]           = useState(appSettings?.globalSystemPrompt ?? '');
  const [saving, setSaving]           = useState(false);
  const [result, setResult]           = useState(null);

  // Dropdown mengikuti nilai terbaru, termasuk saat pill bar chat mengubahnya.
  useEffect(() => {
    if (appSettings?.defaultApprovalMode) setApproval(appSettings.defaultApprovalMode);
  }, [appSettings?.defaultApprovalMode]);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setResult(null);
    try {
      const saved = await postAppSettings({
        engineMode,
        defaultApprovalMode: approval,
        maxToolSteps: Number(steps),
        maxTokens: Number(tokens),
        globalSystemPrompt: prompt,
      });
      // Simpan default approval = pill di kotak input ikut disinkronkan.
      onSaved?.(saved, { approvalModeResync: true });
      setResult({ ok: true, text: 'Pengaturan agent tersimpan.' });
    } catch (err) {
      setResult({ ok: false, text: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div style={{ ...S.label, marginTop: 0 }}>Engine Mode</div>
      <CustomSelect
        options={ENGINE_OPTIONS}
        value={engineMode}
        onChange={setEngineMode}
        ariaLabel="Engine Mode"
      />
      <div style={S.hint}>Auto memakai Ambagent Engine dan fallback ke native bila gagal. Ambagent Engine Only tidak pernah fallback diam-diam.</div>

      <div style={S.label}>Default Approval Mode</div>
      <CustomSelect
        options={APPROVAL_OPTIONS}
        value={approval}
        onChange={setApproval}
        ariaLabel="Default Approval Mode"
      />
      <div style={S.hint}>Dipakai otomatis saat menekan + New Chat (sesi yang sudah terbuka tidak berubah).</div>

      <div style={S.label}>Batas Langkah Tool (maxToolSteps): {steps}</div>
      <div style={S.row}>
        <input
          type="range" min={5} max={100} step={1} value={steps}
          onChange={(e) => setSteps(Number(e.target.value))}
          style={{ flex: 1, accentColor: 'var(--accent)' }}
          aria-label="Batas Langkah Tool"
        />
        <input
          type="number" min={5} max={100} value={steps}
          onChange={(e) => setSteps(Math.max(5, Math.min(100, Number(e.target.value) || 5)))}
          style={{ ...S.input, flex: '0 0 70px' }}
          aria-label="Batas Langkah Tool (angka)"
        />
      </div>
      <div style={S.hint}>Agent berhenti dengan pesan rapi bila jumlah langkah tool mencapai batas ini (5–100).</div>

      <div style={S.label}>Max Output Tokens (maxTokens): {tokens}</div>
      <div style={S.row}>
        <input
          type="range" min={256} max={32768} step={256} value={tokens}
          onChange={(e) => setTokens(Number(e.target.value))}
          style={{ flex: 1, accentColor: 'var(--accent)' }}
          aria-label="Max Output Tokens"
        />
        <input
          type="number" min={256} max={32768} value={tokens}
          onChange={(e) => setTokens(Math.max(256, Math.min(32768, Number(e.target.value) || 256)))}
          style={{ ...S.input, flex: '0 0 90px' }}
          aria-label="Max Output Tokens (angka)"
        />
      </div>
      <div style={S.hint}>Batas token keluaran per respons (256–32768). Untuk model free-tier ketat (mis. Groq) nilai <b>800–1024</b> disarankan agar permintaan tidak ditolak.</div>

      <div style={S.label}>Global System Prompt</div>
      <textarea
        style={S.textarea}
        value={prompt}
        maxLength={4000}
        placeholder="Instruksi tambahan untuk semua sesi, mis: selalu jawab dalam Bahasa Indonesia."
        onChange={(e) => setPrompt(e.target.value)}
        aria-label="Global System Prompt"
      />
      <div style={{ ...S.hint, textAlign: 'right' }}>{prompt.length} / 4000</div>

      <div style={{ ...S.row, marginTop: '14px', justifyContent: 'flex-end' }}>
        <button
          style={{ ...S.btnBase, ...S.btnPrimary, ...(saving ? S.btnDisabled : {}) }}
          onClick={save}
          disabled={saving}
        >
          <IconCheck />
          {saving ? 'Menyimpan…' : 'Simpan Pengaturan'}
        </button>
      </div>
      <Notice result={result} />
    </div>
  );
}

// ── Tab 3: Project Rules ──────────────────────────────────────────────────────
export function ProjectRulesTab({ workspacePath, sessionId }) {
  const [state, setState]     = useState({ loading: true, error: null, exists: false, content: '', root: workspacePath || '' });
  const [draft, setDraft]     = useState('');
  const [saving, setSaving]   = useState(false);
  const [result, setResult]   = useState(null);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const qs = new URLSearchParams();
      if (workspacePath) qs.set('workspacePath', workspacePath);
      else if (sessionId) qs.set('sessionId', sessionId);
      const r = await fetch(`/api/settings/project-rules?${qs.toString()}`);
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      setState({ loading: false, error: null, exists: data.exists, content: data.content, root: data.workspacePath });
      setDraft(data.content || '');
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: err.message }));
    }
  }, [workspacePath, sessionId]);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (saving || !state.root) return;
    setSaving(true);
    setResult(null);
    try {
      const r = await fetch('/api/settings/project-rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspacePath: state.root, content: draft }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      setState((s) => ({ ...s, exists: true, content: draft }));
      setResult({ ok: true, text: 'AMBAGENT.md tersimpan di root workspace.' });
    } catch (err) {
      setResult({ ok: false, text: err.message });
    } finally {
      setSaving(false);
    }
  };

  if (state.loading) return <div style={S.hint}>Memuat aturan project…</div>;
  if (state.error) return <div style={{ ...S.notice, ...S.err }}>Gagal memuat: {state.error}</div>;

  const wsName = state.root ? state.root.split(/[\\/]/).filter(Boolean).pop() : '(default)';
  const dirty = draft !== state.content;

  return (
    <div>
      <div style={{ ...S.label, marginTop: 0 }}>Workspace Aktif</div>
      <div style={S.row}>
        <span style={{ ...S.badge, color: 'var(--text-primary)' }}>{wsName}</span>
        <span style={S.badge}>{state.exists ? 'AMBAGENT.md ada' : 'AMBAGENT.md belum ada'}</span>
      </div>
      <div style={{ ...S.hint, ...S.mono, wordBreak: 'break-all' }}>{state.root}</div>

      <div style={S.label}>Isi AMBAGENT.md</div>
      <textarea
        style={{ ...S.textarea, ...S.mono, minHeight: '220px' }}
        value={draft}
        maxLength={8000}
        spellCheck={false}
        placeholder="Belum ada aturan — tulis di sini atau pakai template awal."
        onChange={(e) => setDraft(e.target.value)}
        aria-label="Isi AMBAGENT.md"
      />
      <div style={{ ...S.hint, textAlign: 'right' }}>{draft.length} / 8000</div>

      <div style={{ ...S.row, marginTop: '12px', justifyContent: 'flex-end' }}>
        {!state.exists && (
          <button style={{ ...S.btnBase, ...S.btnGhost }} onClick={() => setDraft(RULES_TEMPLATE)}>
            Isi Template Awal
          </button>
        )}
        <button
          style={{ ...S.btnBase, ...S.btnPrimary, ...(saving || !dirty ? S.btnDisabled : {}) }}
          onClick={save}
          disabled={saving || !dirty}
        >
          <IconCheck />
          {saving ? 'Menyimpan…' : 'Simpan AMBAGENT.md'}
        </button>
      </div>
      <Notice result={result} />
    </div>
  );
}

// ── Tab 4: Storage & Tampilan ─────────────────────────────────────────────────
export function StorageDisplayTab({ appSettings, onSaved, onHistoryCleared }) {
  const [stats, setStats]         = useState(null);
  const [statsError, setStatsError] = useState(null);
  const [cleanupMode, setCleanupMode] = useState('expired');
  const [cleaning, setCleaning]   = useState(false);
  const [cleanupArmed, setCleanupArmed] = useState(false);
  const [result, setResult]       = useState(null);
  const [wipeArmed, setWipeArmed] = useState(false);
  const [wiping, setWiping]       = useState(false);

  const ui = appSettings?.uiPrefs ?? { autoExpandThought: false, autoExpandBash: true, autoExpandDiff: false, codeFontSize: 'normal' };
  const retention = appSettings?.snapshotRetentionDays ?? 7;

  const loadStats = useCallback(async () => {
    try {
      const r = await fetch('/api/settings/snapshots');
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      setStats(data);
      setStatsError(null);
    } catch (err) {
      setStatsError(err.message);
    }
  }, []);

  useEffect(() => { loadStats(); }, [loadStats]);

  // Konfirmasi dua tahap luruh sendiri bila tidak jadi diklik.
  useEffect(() => {
    if (!wipeArmed) return undefined;
    const t = setTimeout(() => setWipeArmed(false), 5000);
    return () => clearTimeout(t);
  }, [wipeArmed]);
  useEffect(() => {
    if (!cleanupArmed) return undefined;
    const t = setTimeout(() => setCleanupArmed(false), 5000);
    return () => clearTimeout(t);
  }, [cleanupArmed]);

  const patchSettings = async (patch, okText) => {
    setResult(null);
    try {
      const saved = await postAppSettings(patch);
      onSaved?.(saved);
      if (okText) setResult({ ok: true, text: okText });
    } catch (err) {
      setResult({ ok: false, text: err.message });
    }
  };

  const runCleanup = async () => {
    if (cleaning) return;
    if (cleanupMode === 'all' && !cleanupArmed) { setCleanupArmed(true); return; }
    setCleaning(true);
    setCleanupArmed(false);
    setResult(null);
    try {
      const r = await fetch('/api/settings/snapshots/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: cleanupMode }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      setResult({ ok: true, text: `${data.deletedCount} snapshot dihapus, ${data.remainingCount} tersisa.` });
      loadStats();
    } catch (err) {
      setResult({ ok: false, text: err.message });
    } finally {
      setCleaning(false);
    }
  };

  const wipeHistory = async () => {
    if (wiping) return;
    if (!wipeArmed) { setWipeArmed(true); return; }
    setWiping(true);
    setResult(null);
    try {
      const r = await fetch('/api/sessions', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      setWipeArmed(false);
      setResult({ ok: true, text: `Seluruh riwayat dihapus (${data.deletedCount} sesi).` });
      onHistoryCleared?.();
    } catch (err) {
      setResult({ ok: false, text: err.message });
    } finally {
      setWiping(false);
    }
  };

  return (
    <div>
      <div style={{ ...S.sectionTitle, marginTop: 0 }}>Snapshot Backup (.bak)</div>
      <div style={S.statBox}>
        <div>
          <div style={S.statValue}>{stats ? stats.count : '…'}</div>
          <div style={S.statLabel}>file snapshot</div>
        </div>
        <div>
          <div style={S.statValue}>{stats ? formatBytes(stats.totalBytes) : '…'}</div>
          <div style={S.statLabel}>total ukuran</div>
        </div>
      </div>
      {statsError && <div style={{ ...S.notice, ...S.err }}>Gagal memuat statistik: {statsError}</div>}

      <div style={S.label}>Umur auto-cleanup</div>
      <CustomSelect
        options={RETENTION_OPTIONS.map((d) => ({
          value: d,
          label: `${d} hari`,
          description: d <= 3 ? 'Bersih-bersih agresif, ruang cepat kembali' : d >= 30 ? 'Simpan lama, disk lebih penuh' : undefined,
        }))}
        value={retention}
        onChange={(v) => patchSettings({ snapshotRetentionDays: Number(v) }, 'Retensi snapshot diperbarui.')}
        ariaLabel="Umur auto-cleanup snapshot"
      />

      <div style={{ ...S.row, marginTop: '12px' }}>
        <div style={{ flex: '0 0 220px', display: 'flex', minWidth: 0 }}>
          <CustomSelect
            options={CLEANUP_OPTIONS}
            value={cleanupMode}
            onChange={(v) => { setCleanupMode(v); setCleanupArmed(false); }}
            ariaLabel="Mode pembersihan"
          />
        </div>
        <button
          style={{ ...S.btnBase, ...(cleanupMode === 'all' && cleanupArmed ? S.btnDanger : S.btnGhost), ...(cleaning ? S.btnDisabled : {}) }}
          onClick={runCleanup}
          disabled={cleaning}
        >
          <IconBroom />
          {cleaning ? 'Membersihkan…' : cleanupMode === 'all' && cleanupArmed ? 'Yakin? Klik lagi untuk hapus semua' : 'Bersihkan Snapshot Sekarang'}
        </button>
      </div>

      <div style={S.sectionTitle}>Preferensi Tampilan &amp; Timeline</div>
      <Toggle
        label="Expand blok Thought secara default"
        hint="Blok reasoning agent terbuka otomatis di timeline."
        checked={ui.autoExpandThought}
        onChange={(v) => patchSettings({ uiPrefs: { autoExpandThought: v } })}
      />
      <Toggle
        label="Expand output Bash secara default"
        hint="Output terminal terbuka otomatis di timeline."
        checked={ui.autoExpandBash}
        onChange={(v) => patchSettings({ uiPrefs: { autoExpandBash: v } })}
      />
      <Toggle
        label="Expand diff Write/Edit secara default"
        hint="Kartu diff dari tool Write/Edit terbuka otomatis di timeline."
        checked={ui.autoExpandDiff}
        onChange={(v) => patchSettings({ uiPrefs: { autoExpandDiff: v } })}
      />
      <div style={{ ...S.toggleRow, borderBottom: 'none' }}>
        <div>
          <div style={S.toggleLabel}>Ukuran font kode</div>
          <div style={{ ...S.hint, marginTop: '2px' }}>Berlaku untuk blok kode, diff, dan file viewer.</div>
        </div>
        <div style={{ flex: '0 0 130px', display: 'flex', minWidth: 0 }}>
          <CustomSelect
            options={FONT_OPTIONS}
            value={ui.codeFontSize}
            onChange={(v) => patchSettings({ uiPrefs: { codeFontSize: v } })}
            ariaLabel="Ukuran font kode"
          />
        </div>
      </div>

      <div style={S.sectionTitle}>Pintasan Keyboard</div>
      <div style={S.shortcutRow}><span style={S.kbd}>Ctrl+K</span> Cari riwayat chat</div>
      <div style={S.shortcutRow}><span style={S.kbd}>@</span> Sebut file workspace di pesan</div>
      <div style={S.shortcutRow}><span style={S.kbd}>Ctrl+Enter</span> Kirim pesan</div>
      <div style={S.shortcutRow}><span style={S.kbd}>Esc</span> Tutup modal / hentikan agent</div>

      <div style={S.sectionTitle}>Reset</div>
      <div style={S.hint}>Menghapus SEMUA sesi chat beserta pesannya dari database. Tidak bisa dibatalkan.</div>
      <div style={{ ...S.row, marginTop: '10px' }}>
        <button
          style={{ ...S.btnBase, ...S.btnDanger, ...(wiping ? S.btnDisabled : {}) }}
          onClick={wipeHistory}
          disabled={wiping}
        >
          <IconTrash />
          {wiping ? 'Menghapus…' : wipeArmed ? 'Yakin? Klik lagi untuk menghapus permanen' : 'Hapus Semua Riwayat Chat'}
        </button>
        {wipeArmed && (
          <button style={{ ...S.btnBase, ...S.btnGhost }} onClick={() => setWipeArmed(false)}>Batal</button>
        )}
      </div>
      <Notice result={result} />
    </div>
  );
}

// ── Modal shell ───────────────────────────────────────────────────────────────
export default function SettingsModal({
  onClose, workspacePath = null, sessionId = null,
  appSettings = null, onAppSettingsSaved, onHistoryCleared,
  llmSettings = null,
  initialTab = 'providers',
}) {
  const [tab, setTab] = useState(initialTab);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      style={S.backdrop}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-label="Pengaturan"
    >
      <div style={S.card} onClick={(e) => e.stopPropagation()}>
        <div style={S.headerRow}>
          <div style={S.headerIcon}><IconGear size={18} /></div>
          <div style={S.titleBlock}>
            <div style={S.title}>Pengaturan</div>
            <div style={S.subtitle}>Provider LLM, perilaku agent, aturan project, dan penyimpanan.</div>
          </div>
          <button style={S.closeBtn} onClick={onClose} aria-label="Tutup"><IconClose /></button>
        </div>
        <hr style={S.divider} />

        <div style={S.tabs} role="tablist" aria-label="Tab pengaturan">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              style={{ ...S.tab, ...(tab === t.id ? S.tabActive : {}) }}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div style={S.body}>
          {tab === 'providers' && <LlmProviderPanel initialSettings={llmSettings} />}
          {tab === 'agent' && <AgentEngineTab appSettings={appSettings} onSaved={onAppSettingsSaved} />}
          {tab === 'rules' && <ProjectRulesTab workspacePath={workspacePath} sessionId={sessionId} />}
          {tab === 'storage' && (
            <StorageDisplayTab
              appSettings={appSettings}
              onSaved={onAppSettingsSaved}
              onHistoryCleared={onHistoryCleared}
            />
          )}
        </div>
      </div>
    </div>
  );
}