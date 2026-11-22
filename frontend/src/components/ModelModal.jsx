import React, { useCallback, useEffect, useMemo, useState } from 'react';
import ProviderIcon from './ProviderIcon.jsx';
import ModelSelect, { CUSTOM_MODEL_OPTION } from './ModelSelect.jsx';

// ── Icons (SVG inline, thesvg.org style) ─────────────────────────────────────
const IconCpu = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="4" width="16" height="16" rx="2"/>
    <rect x="9" y="9" width="6" height="6"/>
    <line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/>
    <line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/>
    <line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/>
    <line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/>
  </svg>
);
const IconClose = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
);
const IconEye = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
  </svg>
);
const IconEyeOff = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
    <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/>
    <line x1="1" y1="1" x2="23" y2="23"/>
  </svg>
);
const IconBolt = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
  </svg>
);
const IconCheck = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12"/>
  </svg>
);
const IconLoader = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ animation: 'spin 1s linear infinite' }}>
    <path d="M21 12a9 9 0 1 1-6.22-8.56"/>
  </svg>
);
const IconRefresh = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10"/>
    <path d="M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
  </svg>
);

// ── Styles ────────────────────────────────────────────────────────────────────
const S = {
  backdrop: {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(4px)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
    padding: '20px', animation: 'backdropFadeIn 0.2s ease-out',
  },
  card: {
    background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '16px',
    padding: '22px 24px', maxWidth: '600px', width: '100%', maxHeight: '88vh',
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
  title: { fontSize: '15.5px', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3 },
  subtitle: { fontSize: '12px', color: 'var(--text-muted)', marginTop: '3px' },
  closeBtn: {
    background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer',
    padding: '4px', borderRadius: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  divider: { border: 'none', borderTop: '1px solid var(--border)', margin: '0 0 14px' },
  body: { overflowY: 'auto', paddingRight: '2px' },
  label: {
    fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em',
    color: 'var(--text-muted)', marginBottom: '7px', marginTop: '14px',
  },
  providerGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' },
  providerBtn: {
    display: 'flex', alignItems: 'center', gap: '10px',
    background: 'rgba(0,0,0,0.22)', border: '1px solid var(--border)', borderRadius: '10px',
    padding: '9px 11px', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
  },
  providerText: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 },
  providerLabel: { fontSize: '12.5px', fontWeight: 600, color: 'var(--text-primary)' },
  providerMeta: { fontSize: '10.5px', color: 'var(--text-muted)' },
  row: { display: 'flex', gap: '8px' },
  input: {
    flex: 1, minWidth: 0, background: 'rgba(0,0,0,0.35)', border: '1px solid var(--border)',
    borderRadius: '8px', padding: '9px 12px', color: 'var(--text-primary)',
    fontFamily: 'var(--font-mono)', fontSize: '12.5px', outline: 'none',
  },
  keyWrap: { position: 'relative', display: 'flex', flex: 1, minWidth: 0 },
  eyeBtn: {
    position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)',
    background: 'transparent', border: 'none', color: 'var(--text-muted)',
    cursor: 'pointer', padding: '4px', display: 'flex', alignItems: 'center',
  },
  hint: { fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '6px', lineHeight: 1.5 },
  testBox: {
    marginTop: '12px', borderRadius: '8px', padding: '9px 12px', fontSize: '12.5px',
    lineHeight: 1.55, wordBreak: 'break-word',
  },
  footer: {
    display: 'flex', alignItems: 'center', gap: '10px', marginTop: '16px',
    paddingTop: '14px', borderTop: '1px solid var(--border)',
  },
  footerInfo: {
    flex: 1, minWidth: 0, fontSize: '11.5px', color: 'var(--text-muted)',
    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
  },
  btnBase: {
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
    borderRadius: '8px', padding: '9px 16px', fontSize: '13px', fontWeight: 600,
    cursor: 'pointer', fontFamily: 'inherit', border: '1px solid transparent', flexShrink: 0,
  },
  btnGhost: { background: 'transparent', border: '1px solid var(--border)', color: 'var(--text-primary)' },
  btnPrimary: { background: 'var(--accent)', border: '1px solid var(--accent)', color: 'var(--on-accent)' },
  btnDisabled: { opacity: 0.45, cursor: 'not-allowed' },
  smallBtn: {
    background: 'transparent', border: '1px solid var(--border)', borderRadius: '8px',
    padding: '9px 12px', color: 'var(--text-muted)', fontSize: '12px', fontWeight: 600,
    cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0, display: 'flex',
    alignItems: 'center', gap: '5px',
  },
  urlLine: {
    fontFamily: 'var(--font-mono)', fontSize: '10.5px', color: 'var(--text-muted)',
    opacity: 0.75, marginTop: '4px', wordBreak: 'break-all',
  },
  loading: { padding: '30px 10px', textAlign: 'center', fontSize: '13px', color: 'var(--text-muted)' },
};

const CUSTOM = CUSTOM_MODEL_OPTION;

export function LlmProviderPanel({ onClose, onSaved, initialSettings = null }) {
  // Preloaded settings (settings tab, SSR harness) seed the fields directly — the
  // fetch effect below bails out when they are present.
  const preloaded = initialSettings
    ? initialSettings.providers?.find((p) => p.id === initialSettings.activeProvider) || null
    : null;
  const [settings, setSettings]   = useState(initialSettings);
  const [providerId, setProvider] = useState(initialSettings?.activeProvider || null);
  const [model, setModel]         = useState(initialSettings?.activeModel || preloaded?.defaultModel || '');
  const [customMode, setCustom]   = useState(
    Boolean(initialSettings) && !preloaded?.models?.includes(initialSettings.activeModel)
  );
  const [apiKey, setApiKey]       = useState('');
  const [baseUrl, setBaseUrl]     = useState(preloaded?.baseUrl || '');
  const [showKey, setShowKey]     = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [testResult, setTestResult] = useState(null);
  const [testing, setTesting]     = useState(false);
  const [saving, setSaving]       = useState(false);
  const [error, setError]         = useState(null);
  const [apiModels, setApiModels] = useState(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsNote, setModelsNote] = useState(null);

  // ── Load current settings ──────────────────────────────────────────────────
  useEffect(() => {
    if (initialSettings) return; // preloaded (e.g. SSR harness) — nothing to fetch
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch('/api/settings/llm');
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
        if (cancelled) return;

        setSettings(data);
        setProvider(data.activeProvider);
        const active = data.providers.find((p) => p.id === data.activeProvider);
        const isPreset = active?.models?.includes(data.activeModel);
        setCustom(!isPreset);
        setModel(data.activeModel || active?.defaultModel || '');
        setBaseUrl(active?.baseUrl || '');
      } catch (err) {
        if (!cancelled) setLoadError(err.message);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const provider = useMemo(
    () => settings?.providers.find((p) => p.id === providerId) || null,
    [settings, providerId]
  );

  const selectProvider = (id) => {
    const next = settings.providers.find((p) => p.id === id);
    setProvider(id);
    setModel(next?.defaultModel || '');
    setCustom(!next?.defaultModel);          // providers without a preset (custom) start in manual mode
    setBaseUrl(next?.baseUrl || '');
    setApiKey('');
    setShowKey(false);
    setTestResult(null);
    setError(null);
    setApiModels(null);
    setModelsNote(null);
  };

  // Model IDs straight from the provider (authoritative, key-aware).
  const loadModels = async () => {
    if (!providerId || loadingModels) return;
    setLoadingModels(true);
    setModelsNote(null);
    setError(null);
    try {
      const qs = new URLSearchParams({ provider: providerId });
      if (apiKey.trim()) qs.set('apiKey', apiKey.trim());
      if (baseUrlDirty) qs.set('baseUrl', baseUrl.trim());
      const r = await fetch(`/api/settings/llm/models?${qs.toString()}`);
      const data = await r.json().catch(() => ({}));
      if (data.ok && Array.isArray(data.models)) {
        setApiModels(data.models);
        setModelsNote(`${data.models.length} model dari API${data.models.includes(model) ? '' : ' — model aktif tidak ada di daftar'}`);
      } else {
        setModelsNote(null);
        setError(data.error || 'Gagal memuat daftar model dari provider.');
      }
    } catch (err) {
      setError(`Gagal memuat daftar model: ${err.message}`);
    } finally {
      setLoadingModels(false);
    }
  };

  const modelOptions = useMemo(() => {
    const base = apiModels && apiModels.length > 0 ? apiModels : (provider?.models || []);
    const list = [...base];
    if (model && !list.includes(model)) list.unshift(model);
    return list;
  }, [apiModels, provider, model]);

  const handleModelSelect = (value) => {
    if (value === CUSTOM) {
      setCustom(true);
      setModel('');
    } else {
      setCustom(false);
      setModel(value);
    }
    setTestResult(null);
  };

  const runTest = async () => {
    if (!providerId || !model.trim() || testing) return;
    setTesting(true);
    setTestResult(null);
    setError(null);
    try {
      const r = await fetch('/api/settings/llm/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: providerId,
          model: model.trim(),
          baseUrl: baseUrlDirty ? baseUrl.trim() : undefined,
          apiKey: apiKey.trim() || undefined,
        }),
      });
      const data = await r.json().catch(() => ({}));
      setTestResult(data);
    } catch (err) {
      setTestResult({ ok: false, error: `Gagal mengetes koneksi: ${err.message}` });
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    if (!providerId || !model.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        activeProvider: providerId,
        activeModel: model.trim(),
        apiKeys: apiKey.trim() ? { [providerId]: apiKey.trim() } : {},
        // Only send Base URL when it differs from the effective default — empty string resets it.
        baseUrls: baseUrlDirty ? { [providerId]: baseUrl.trim() } : {},
      };
      const r = await fetch('/api/settings/llm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      if (onSaved) onSaved(data);
      onClose?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  // Providers without a key requirement (Ollama, custom endpoints) are allowed through.
  const needsKey = Boolean(provider) && (provider.requiresKey || provider.optionalKey);
  const baseUrlDirty = Boolean(provider) && baseUrl.trim() !== (provider.baseUrl || '');

  const canSave = Boolean(providerId) && model.trim().length > 0 && !saving;
  const keyMasked = provider?.apiKeyMasked;

  return (
    <>

        {loadError && <div style={{ ...S.testBox, background: 'rgba(239,68,68,0.09)', border: '1px solid rgba(239,68,68,0.35)', color: 'var(--danger)' }}>
          Gagal memuat pengaturan: {loadError}
        </div>}

        {!settings && !loadError && <div style={S.loading}>Memuat pengaturan…</div>}

        {settings && (
          <div style={S.body}>
            {/* Provider */}
            <div style={{ ...S.label, marginTop: 0 }}>Provider</div>
            <div style={S.providerGrid}>
              {settings.providers.map((p) => {
                const active = p.id === providerId;
                return (
                  <button
                    key={p.id}
                    onClick={() => selectProvider(p.id)}
                    style={{
                      ...S.providerBtn,
                      borderColor: active ? 'var(--accent)' : 'var(--border)',
                      background: active ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.22)',
                    }}
                  >
                    <ProviderIcon providerId={p.id} size={20} />
                    <span style={S.providerText}>
                      <span style={S.providerLabel}>{p.label}</span>
                      <span style={S.providerMeta}>
                        {p.requiresKey
                          ? (p.apiKeySet ? 'API key tersimpan' : 'butuh API key')
                          : p.optionalKey
                            ? (p.apiKeySet ? 'key tersimpan (opsional)' : 'key opsional')
                            : 'tanpa API key'}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            {provider?.note && <div style={S.hint}>{provider.note}</div>}

            {/* Base URL — editable for every provider, persisted per provider */}
            {provider && (
              <>
                <div style={S.label}>Base URL — {provider.label}</div>
                <div style={S.row}>
                  <input
                    style={S.input}
                    value={baseUrl}
                    placeholder="https://.../v1"
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(e) => { setBaseUrl(e.target.value); setTestResult(null); setApiModels(null); }}
                  />
                </div>
                <div style={S.hint}>
                  {baseUrlDirty
                    ? `Akan disimpan sebagai override untuk ${provider.id} saat menekan Simpan. Kosongkan untuk kembali ke default.`
                    : (provider.baseUrlIsCustom
                      ? 'Memakai override tersimpan. Kosongkan + Simpan untuk kembali ke default provider.'
                      : 'Default provider — ubah bila memakai proxy/self-host, lalu Simpan.')}
                </div>
              </>
            )}

            {/* Model */}
            <div style={S.label}>Model</div>
            <div style={S.row}>
              <ModelSelect
                key={providerId || 'no-provider'}
                models={modelOptions}
                value={model}
                onChange={handleModelSelect}
                isCustomMode={customMode}
                onSelectCustomMode={() => handleModelSelect(CUSTOM)}
                placeholder="Pilih model"
                disabled={!provider}
              />
              <button
                style={{ ...S.smallBtn, ...(loadingModels ? S.btnDisabled : {}) }}
                onClick={loadModels}
                disabled={loadingModels}
                title="Ambil daftar model yang benar-benar tersedia untuk API key ini"
              >
                {loadingModels ? <IconLoader /> : <IconRefresh />}
                {loadingModels ? 'Memuat…' : 'Muat model'}
              </button>
            </div>
            {modelsNote && <div style={S.hint}>{modelsNote}</div>}
            {customMode && (
              <div style={{ ...S.row, marginTop: '8px' }}>
                <input
                  style={S.input}
                  value={model}
                  placeholder="contoh: qwen/qwen3-coder:free"
                  spellCheck={false}
                  onChange={(e) => { setModel(e.target.value); setTestResult(null); }}
                />
              </div>
            )}

            {/* API key */}
            {needsKey ? (
              <>
                <div style={S.label}>API Key — {provider.label}{provider.optionalKey ? ' (opsional)' : ''}</div>
                <div style={S.row}>
                  <div style={S.keyWrap}>
                    <input
                      style={{ ...S.input, paddingRight: '34px', width: '100%' }}
                      type={showKey ? 'text' : 'password'}
                      value={apiKey}
                      placeholder={keyMasked ? `Tersimpan: ${keyMasked}` : 'Belum ada key — tempel di sini'}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(e) => { setApiKey(e.target.value); setTestResult(null); }}
                    />
                    <button
                      style={S.eyeBtn}
                      onClick={() => setShowKey((v) => !v)}
                      title={showKey ? 'Sembunyikan' : 'Tampilkan'}
                      aria-label={showKey ? 'Sembunyikan API key' : 'Tampilkan API key'}
                    >
                      {showKey ? <IconEyeOff /> : <IconEye />}
                    </button>
                  </div>
                </div>
                <div style={S.hint}>
                  {keyMasked
                    ? 'Key lama tetap dipakai bila kolom dibiarkan kosong. Isi hanya jika ingin mengganti.'
                    : 'Key disimpan lokal di backend/data/llm-settings.json (git-ignored).'}
                </div>
              </>
            ) : (
              <div style={S.hint}>Ollama berjalan lokal — tidak perlu API key.</div>
            )}

            {/* Test result */}
            {testResult && (
              <div
                style={{
                  ...S.testBox,
                  background: testResult.ok ? 'rgba(63,185,80,0.10)' : 'rgba(239,68,68,0.09)',
                  border: `1px solid ${testResult.ok ? 'rgba(63,185,80,0.4)' : 'rgba(239,68,68,0.35)'}`,
                  color: testResult.ok ? 'var(--success)' : 'var(--danger)',
                }}
              >
                {testResult.ok
                  ? `Terhubung ke ${testResult.provider}/${testResult.model} dalam ${testResult.latencyMs} ms${testResult.reply ? ` — "${testResult.reply}"` : ''}`
                  : testResult.error}
                {testResult.url && <div style={S.urlLine}>URL: {testResult.url}</div>}
                {!testResult.ok && testResult.suggestedModel && (
                  <button
                    style={{ ...S.smallBtn, marginTop: '8px', color: 'var(--text-primary)' }}
                    onClick={() => {
                      setModel(testResult.suggestedModel);
                      setCustom(!(provider?.models || []).includes(testResult.suggestedModel));
                      setTestResult(null);
                      setError(null);
                    }}
                  >
                    Pakai {testResult.suggestedModel}
                  </button>
                )}
              </div>
            )}

            {error && (
              <div style={{ ...S.testBox, background: 'rgba(239,68,68,0.09)', border: '1px solid rgba(239,68,68,0.35)', color: 'var(--danger)' }}>
                {error}
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div style={S.footer}>
          <span style={S.footerInfo} title={`${providerId || ''}/${model}`}>
            {providerId ? `${provider?.label || providerId} · ${model || '—'}` : ''}
          </span>
          <button
            style={{ ...S.btnBase, ...S.btnGhost, ...(providerId && model.trim() && !testing ? {} : S.btnDisabled) }}
            onClick={runTest}
            disabled={!providerId || !model.trim() || testing}
          >
            {testing ? <IconLoader /> : <IconBolt />}
            {testing ? 'Menguji…' : 'Tes Koneksi'}
          </button>
          <button
            style={{ ...S.btnBase, ...S.btnPrimary, ...(canSave ? {} : S.btnDisabled) }}
            onClick={save}
            disabled={!canSave}
          >
            <IconCheck />
            {saving ? 'Menyimpan…' : 'Simpan'}
          </button>
        </div>
    </>
  );
}

/** Modal shell (backdrop + header + Esc) around the shared provider panel. */
export default function ModelModal({ onClose, onSaved, initialSettings = null }) {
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
    >
      <div style={S.card} onClick={(e) => e.stopPropagation()}>
        <div style={S.headerRow}>
        <div style={S.headerIcon}><IconCpu size={18} /></div>
        <div style={S.titleBlock}>
        <div style={S.title}>Model &amp; Provider</div>
        <div style={S.subtitle}>Pilih LLM yang dipakai Ambagent. Semua provider memakai API [OI]-Compatible.</div>
        </div>
        <button style={S.closeBtn} onClick={onClose} aria-label="Tutup"><IconClose /></button>
        </div>
        <hr style={S.divider} />
        <LlmProviderPanel onClose={onClose} onSaved={onSaved} initialSettings={initialSettings} />
      </div>
    </div>
  );
}
