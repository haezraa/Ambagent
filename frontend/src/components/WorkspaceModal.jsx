import React, { useCallback, useEffect, useState } from 'react';

// ── Icons (SVG inline, thesvg.org style) ─────────────────────────────────────
const IconFolder = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
  </svg>
);
const IconFolderOpen = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 19V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2v1"/>
    <path d="M2 19l3.5-8h16L18 19z"/>
  </svg>
);
const IconArrowUp = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>
  </svg>
);
const IconClose = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
);
const IconCheck = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12"/>
  </svg>
);
const IconChevronRight = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="9 18 15 12 9 6"/>
  </svg>
);

// ── Styles ────────────────────────────────────────────────────────────────────
const S = {
  backdrop: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(0,0,0,0.75)',
    backdropFilter: 'blur(4px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
    padding: '20px',
    animation: 'backdropFadeIn 0.2s ease-out',
  },
  card: {
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: '16px',
    padding: '22px 24px',
    maxWidth: '600px',
    width: '100%',
    maxHeight: '85vh',
    display: 'flex',
    flexDirection: 'column',
    boxShadow: '0 20px 60px rgba(0,0,0,0.6)',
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
    background: 'transparent', border: 'none', color: 'var(--text-muted)',
    cursor: 'pointer', padding: '4px', borderRadius: '6px', display: 'flex',
    alignItems: 'center', justifyContent: 'center',
  },
  divider: { border: 'none', borderTop: '1px solid var(--border)', margin: '0 0 14px' },
  label: {
    fontSize: '11px', fontWeight: 600, textTransform: 'uppercase',
    letterSpacing: '0.08em', color: 'var(--text-muted)', marginBottom: '7px',
  },
  inputRow: { display: 'flex', gap: '8px', marginBottom: '14px' },
  input: {
    flex: 1, minWidth: 0, background: 'rgba(0,0,0,0.35)',
    border: '1px solid var(--border)', borderRadius: '8px',
    padding: '9px 12px', color: 'var(--text-primary)',
    fontFamily: 'var(--font-mono)', fontSize: '12.5px', outline: 'none',
  },
  smallBtn: {
    background: 'transparent', border: '1px solid var(--border)',
    borderRadius: '8px', padding: '9px 14px', color: 'var(--text-primary)',
    fontSize: '12.5px', fontWeight: 600, cursor: 'pointer',
    fontFamily: 'inherit', flexShrink: 0,
  },
  browseBox: {
    border: '1px solid var(--border)', borderRadius: '10px',
    background: 'rgba(0,0,0,0.22)', overflow: 'hidden',
    display: 'flex', flexDirection: 'column', minHeight: 0,
  },
  browseBar: {
    display: 'flex', alignItems: 'center', gap: '8px',
    padding: '8px 10px', borderBottom: '1px solid var(--border)',
  },
  currentPath: {
    flex: 1, minWidth: 0, fontFamily: 'var(--font-mono)', fontSize: '11.5px',
    color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden',
    textOverflow: 'ellipsis', direction: 'ltr',
  },
  upBtn: {
    background: 'transparent', border: '1px solid var(--border)',
    borderRadius: '6px', color: 'var(--text-muted)', cursor: 'pointer',
    padding: '4px 6px', display: 'flex', alignItems: 'center',
  },
  list: { maxHeight: '230px', overflowY: 'auto', padding: '6px' },
  dirRow: {
    display: 'flex', alignItems: 'center', gap: '9px', width: '100%',
    background: 'transparent', border: 'none', borderRadius: '7px',
    padding: '7px 9px', color: 'var(--text-primary)', fontSize: '13px',
    cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
  },
  dirName: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  dirIcon: { color: 'var(--accent)', flexShrink: 0, display: 'flex' },
  chevron: { color: 'var(--text-muted)', opacity: 0.6, display: 'flex' },
  emptyList: { padding: '18px 10px', textAlign: 'center', fontSize: '12.5px', color: 'var(--text-muted)' },
  roots: { display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '10px' },
  rootChip: {
    background: 'rgba(255,255,255,0.07)', border: '1px solid var(--border)',
    borderRadius: '14px', padding: '3px 10px', fontSize: '11.5px',
    color: 'var(--text-muted)', cursor: 'pointer', fontFamily: 'var(--font-mono)',
  },
  error: {
    marginTop: '12px', background: 'rgba(239,68,68,0.09)',
    border: '1px solid rgba(239,68,68,0.35)', borderRadius: '8px',
    padding: '8px 12px', fontSize: '12.5px', color: 'var(--danger)',
    wordBreak: 'break-word',
  },
  hint: {
    marginTop: '12px', background: 'rgba(255,255,255,0.05)',
    border: '1px solid var(--border)', borderRadius: '8px',
    padding: '8px 12px', fontSize: '12.5px', color: 'var(--text-muted)',
  },
  footer: {
    display: 'flex', alignItems: 'center', gap: '10px',
    marginTop: '16px', paddingTop: '14px', borderTop: '1px solid var(--border)',
  },
  selectedPath: {
    flex: 1, minWidth: 0, fontFamily: 'var(--font-mono)', fontSize: '11.5px',
    color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  btnBase: {
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
    borderRadius: '8px', padding: '9px 16px', fontSize: '13px',
    fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
    border: '1px solid transparent', flexShrink: 0,
  },
  btnGhost: { background: 'transparent', border: '1px solid var(--border)', color: 'var(--text-primary)' },
  btnPrimary: { background: 'var(--accent)', border: '1px solid var(--accent)', color: 'var(--on-accent)' },
  btnDisabled: { opacity: 0.45, cursor: 'not-allowed' },
};

// ── Component ────────────────────────────────────────────────────────────────

export default function WorkspaceModal({ sessionId, currentPath, onClose, onWorkspaceChange, onApplied, onDraftSelect }) {
  const [pathInput, setPathInput]   = useState(currentPath || '');
  const [listing, setListing]       = useState(null);
  const [loading, setLoading]       = useState(false);
  const [error, setError]           = useState(null);
  const [applying, setApplying]     = useState(false);
  const [picking, setPicking]       = useState(false);

  const browse = useCallback(async (target) => {
    setLoading(true);
    setError(null);
    try {
      const query = target ? `?path=${encodeURIComponent(target)}` : '';
      const r = await fetch(`/api/fs/browse${query}`);
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(data.error || `Gagal membuka folder (HTTP ${r.status}).`);
        return;
      }
      setListing(data);
      setPathInput(data.currentPath);
    } catch (err) {
      setError(`Gagal membuka folder: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  // Start browsing at the session's current workspace.
  useEffect(() => { browse(currentPath || ''); }, [browse, currentPath]);

  // "Buka" → native folder dialog (Explorer on Windows), then list the result.
  const pickNativeFolder = useCallback(async () => {
    if (picking) return;
    setPicking(true);
    setError(null);
    try {
      const r = await fetch('/api/workspace/pick-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initialPath: pathInput.trim() || listing?.currentPath || '' }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(data.error || `Gagal membuka dialog folder (HTTP ${r.status}).`);
        return;
      }
      if (data.canceled || !data.path) return;
      setPathInput(data.path);
      await browse(data.path);
    } catch (err) {
      setError(`Gagal membuka dialog folder: ${err.message}`);
    } finally {
      setPicking(false);
    }
  }, [picking, pathInput, listing, browse]);

  // Esc to close
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleApply = async () => {
    const target = pathInput.trim();
    if (!target || applying) return;

    // Draft chat (no session yet): remember the folder locally; it is sent with
    // the first message and the backend creates the session with it.
    if (!sessionId) {
      if (onDraftSelect) onDraftSelect(target);
      onClose();
      return;
    }

    setApplying(true);
    setError(null);
    const res = await onWorkspaceChange(sessionId, target);
    setApplying(false);
    if (res?.ok) {
      if (onApplied) onApplied(res.projectPath);
      onClose();
    } else {
      setError(res?.error || 'Gagal menyimpan workspace.');
    }
  };

  const directories = listing?.directories || [];
  const canApply = pathInput.trim().length > 0 && !applying;

  return (
    <div
      style={S.backdrop}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      role="dialog"
      aria-modal="true"
    >
      <div style={S.card} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={S.headerRow}>
          <div style={S.headerIcon}><IconFolderOpen size={18} /></div>
          <div style={S.titleBlock}>
            <div style={S.title}>Workspace Proyek</div>
            <div style={S.subtitle}>
              Agen hanya bisa membaca & mengubah file di dalam folder ini.
            </div>
          </div>
          <button style={S.closeBtn} onClick={onClose} aria-label="Tutup"><IconClose /></button>
        </div>
        <hr style={S.divider} />

        {/* Path input */}
        <div style={S.label}>Path folder</div>
        <div style={S.inputRow}>
          <input
            style={S.input}
            value={pathInput}
            placeholder={'C:\\Project\\WebSaya'}
            spellCheck={false}
            onChange={(e) => setPathInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') browse(pathInput); }}
          />
          <button
            style={{ ...S.smallBtn, ...((loading || picking) ? S.btnDisabled : {}) }}
            onClick={pickNativeFolder}
            disabled={loading || picking}
            title="Pilih folder lewat dialog sistem (Explorer)"
          >
            {picking ? 'Memilih…' : 'Buka'}
          </button>
        </div>

        {/* Folder browser */}
        <div style={S.browseBox}>
          <div style={S.browseBar}>
            <button
              style={{ ...S.upBtn, ...(listing?.parentPath ? {} : S.btnDisabled) }}
              onClick={() => listing?.parentPath && browse(listing.parentPath)}
              disabled={!listing?.parentPath}
              title="Naik satu level"
            >
              <IconArrowUp />
            </button>
            <span style={S.currentPath} title={listing?.currentPath || pathInput}>
              {listing?.currentPath || pathInput || '—'}
            </span>
          </div>

          <div style={S.list}>
            {directories.length === 0 ? (
              <div style={S.emptyList}>
                {loading ? 'Memuat folder…' : 'Tidak ada subfolder di sini.'}
              </div>
            ) : (
              directories.map((dir) => (
                <button
                  key={dir.name}
                  style={S.dirRow}
                  onClick={() => browse(dir.name)}
                  onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.07)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                >
                  <span style={S.dirIcon}><IconFolder /></span>
                  <span style={S.dirName}>{dir.label}</span>
                  <span style={S.chevron}><IconChevronRight /></span>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Drive roots (Windows) */}
        {listing?.roots?.length > 0 && (
          <div style={S.roots}>
            {listing.roots.map((root) => (
              <button key={root} style={S.rootChip} onClick={() => browse(root)}>
                {root}
              </button>
            ))}
          </div>
        )}

        {!sessionId && (
          <div style={S.hint}>Folder ini dipakai untuk sesi baru saat pesan pertama dikirim.</div>
        )}

        {error && <div style={S.error}>{error}</div>}

        {/* Footer */}
        <div style={S.footer}>
          <span style={S.selectedPath} title={pathInput}>
            {pathInput || 'Pilih folder…'}
          </span>
          <button style={{ ...S.btnBase, ...S.btnGhost }} onClick={onClose}>Batal</button>
          <button
            style={{ ...S.btnBase, ...S.btnPrimary, ...(canApply ? {} : S.btnDisabled) }}
            onClick={handleApply}
            disabled={!canApply}
          >
            <IconCheck />
            {applying ? 'Menyimpan…' : 'Gunakan Folder Ini'}
          </button>
        </div>
      </div>
    </div>
  );
}
