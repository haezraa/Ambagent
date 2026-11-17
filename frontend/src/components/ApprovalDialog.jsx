import React, { useEffect, useCallback } from 'react';
import { diffLines } from 'diff';

// ── Icons (SVG standar) ───────────────────────────────────────────────────────
const IconWarning = () => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
    <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
  </svg>
);
const IconTerminal = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>
  </svg>
);
const IconFile = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
    <polyline points="14 2 14 8 20 8"/>
    <line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>
    <polyline points="10 9 9 9 8 9"/>
  </svg>
);

// ── Inline Diff Viewer ────────────────────────────────────────────────────────
function DiffViewer({ oldText, newText }) {
  const parts = diffLines(oldText || '', newText || '');
  let oldLine = 1;
  let newLine = 1;

  const rows = [];
  for (const part of parts) {
    const lines = part.value.split('\n');
    // diffLines adds trailing empty string — trim it
    if (lines[lines.length - 1] === '') lines.pop();

    for (const line of lines) {
      if (part.removed) {
        rows.push({ type: 'removed', oldNum: oldLine++, newNum: null, text: line });
      } else if (part.added) {
        rows.push({ type: 'added', oldNum: null, newNum: newLine++, text: line });
      } else {
        rows.push({ type: 'context', oldNum: oldLine++, newNum: newLine++, text: line });
      }
    }
  }

  return (
    <div style={{ overflowX: 'auto', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '12.5px' }}>
      <table className="diff-table">
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className={`diff-line-${row.type}`}>
              <td className="diff-gutter">{row.oldNum ?? ''}</td>
              <td className="diff-gutter">{row.newNum ?? ''}</td>
              <td className="diff-gutter" style={{ width: '18px', textAlign: 'center' }}>
                {row.type === 'added' ? '+' : row.type === 'removed' ? '−' : ' '}
              </td>
              <td style={{ width: '100%' }}>{row.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────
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
    padding: '24px 28px',
    maxWidth: '640px',
    width: '100%',
    maxHeight: '85vh',
    overflowY: 'auto',
    boxShadow: '0 20px 60px rgba(0,0,0,0.6)',
    animation: 'cardSlideIn 0.25s ease-out',
  },
  headerRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '12px',
    marginBottom: '16px',
  },
  titleBlock: { flex: 1 },
  title: { fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3 },
  subtitle: { fontSize: '12px', color: 'var(--text-muted)', marginTop: '3px' },
  divider: { border: 'none', borderTop: '1px solid var(--border)', margin: '0 0 16px' },
  label: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    fontSize: '11px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    color: 'var(--text-muted)',
    marginBottom: '8px',
  },
  terminalBox: {
    background: 'rgba(0,0,0,0.35)',
    border: '1px solid var(--border)',
    borderLeft: '3px solid var(--border-strong)',
    borderRadius: '8px',
    padding: '10px 14px',
    fontFamily: 'var(--font-mono)',
    fontSize: '13px',
    color: 'var(--text-primary)',
    wordBreak: 'break-all',
    marginBottom: '16px',
  },
  descBox: {
    background: 'rgba(239,68,68,0.07)',
    border: '1px solid rgba(239,68,68,0.2)',
    borderRadius: '8px',
    padding: '10px 14px',
    fontSize: '13.5px',
    color: 'var(--text-primary)',
    lineHeight: 1.6,
    marginBottom: '16px',
    wordBreak: 'break-word',
  },
  btnRow: { display: 'flex', gap: '10px', marginTop: '20px' },
  btnBase: {
    flex: 1,
    padding: '10px 0',
    borderRadius: '8px',
    border: 'none',
    fontSize: '14px',
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'opacity 0.15s, transform 0.1s',
    fontFamily: 'inherit',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
  },
  btnApprove: { background: 'var(--accent)', color: 'var(--on-accent)' },
  btnReject:  { background: 'rgba(255,255,255,0.1)', color: 'var(--text-primary)', border: '1px solid var(--border)' },
  footer: {
    marginTop: '14px',
    fontSize: '11.5px',
    color: 'var(--text-muted)',
    lineHeight: 1.6,
    padding: '8px 12px',
    background: 'rgba(255,255,255,0.04)',
    borderRadius: '6px',
    borderLeft: '3px solid var(--border)',
  },
};

/**
 * @param {{
 *   approval: { requestId: string, action: string, description: string },
 *   onApprove: (id:string) => void,
 *   onReject: (id:string) => void,
 * }} props
 */
export default function ApprovalDialog({ approval, onApprove, onReject }) {
  const { requestId, action, description } = approval;

  const handleKeyDown = useCallback((e) => {
    if (e.key === 'Escape') onReject(requestId);
  }, [requestId, onReject]);

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  const hover = (bg) => (e) => { e.currentTarget.style.opacity = bg ? '0.85' : '1'; };

  // ── Detect action type to render smart content ────────────────────────────
  const isTerminal = action === 'run_terminal';
  const isFileWrite = action === 'write_file' || action === 'edit_file';
  const isDelete   = action === 'delete_file';

  // Extract command / diff info from description string (best-effort parsing)
  let commandStr = '';
  let oldCode = '';
  let newCode = '';

  if (isTerminal) {
    // description contains the command after the last colon
    const m = description.match(/["']([^"']+)["']/) || description.match(/command[:\s]+(.+)/i);
    commandStr = m ? m[1] : description;
  }

  if (isFileWrite) {
    // description may carry JSON payload embedded by the backend
    // We try to extract old/new from the args the agent passed.
    // Fallback: show raw description.
    try {
      const json = description.match(/\{[\s\S]*\}/);
      if (json) {
        const parsed = JSON.parse(json[0]);
        oldCode = parsed.old_content ?? parsed.original ?? '';
        newCode = parsed.content ?? parsed.new_content ?? parsed.new_content ?? '';
      }
    } catch (_) {}
  }

  // Extract file path for delete warning
  let deletePath = '';
  if (isDelete) {
    try {
      const json = description.match(/\{[\s\S]*\}/);
      if (json) {
        const parsed = JSON.parse(json[0]);
        deletePath = parsed.path ?? '';
      }
    } catch (_) {}
    if (!deletePath) {
      const m = description.match(/['"]([^'"]+)['"]/);
      deletePath = m ? m[1] : description;
    }
  }

  const actionLabel = {
    write_file:   'Tulis File',
    edit_file:    'Edit File',
    run_terminal: 'Jalankan Terminal',
    delete_file:  'Hapus File',
  }[action] ?? action;

  return (
    <div
      style={S.backdrop}
      onClick={(e) => { if (e.target === e.currentTarget) onReject(requestId); }}
      role="dialog"
      aria-modal="true"
    >
      <div style={S.card} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={S.headerRow}>
          <IconWarning />
          <div style={S.titleBlock}>
            <div style={S.title}>Tindakan Berisiko Terdeteksi</div>
            <div style={S.subtitle}>Aksi: <strong>{actionLabel}</strong></div>
          </div>
        </div>
        <hr style={S.divider} />

        {/* Terminal view */}
        {isTerminal && (
          <>
            <div style={S.label}><IconTerminal /> Perintah yang akan dieksekusi</div>
            <div style={S.terminalBox}>$ {commandStr || description}</div>
          </>
        )}

        {/* Delete warning */}
        {isDelete && (
          <div style={{
            background: 'rgba(239,68,68,0.12)',
            border: '2px solid var(--accent)',
            borderRadius: '10px',
            padding: '16px 20px',
            marginBottom: '16px',
          }}>
            <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--accent)', marginBottom: '10px' }}>
              ⚠️ PERINGATAN: File ini akan dihapus secara permanen. Anda yakin?
            </div>
            <div style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '13px',
              color: 'var(--text-primary)',
              background: 'rgba(0,0,0,0.3)',
              padding: '8px 12px',
              borderRadius: '6px',
              wordBreak: 'break-all',
            }}>
              {deletePath || description}
            </div>
          </div>
        )}

        {/* File diff view */}
        {isFileWrite && oldCode && newCode ? (
          <>
            <div style={S.label}><IconFile /> Perubahan Kode (merah = lama · hijau = baru)</div>
            <div style={{ marginBottom: '16px' }}>
              <DiffViewer oldText={oldCode} newText={newCode} />
            </div>
          </>
        ) : (
          /* Fallback generic description */
          !isTerminal && !isDelete && (
            <>
              <div style={S.label}><IconFile /> Deskripsi Tindakan</div>
              <div style={S.descBox}>{description}</div>
            </>
          )
        )}

        {/* Buttons */}
        <div style={S.btnRow}>
          <button
            style={{ ...S.btnBase, ...S.btnReject }}
            onClick={() => onReject(requestId)}
            onMouseEnter={hover(false)}
            onMouseLeave={hover(true)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            Tolak
          </button>
          <button
            style={{ ...S.btnBase, ...S.btnApprove }}
            onClick={() => onApprove(requestId)}
            onMouseEnter={hover(false)}
            onMouseLeave={hover(true)}
            onMouseDown={(e) => { e.currentTarget.style.transform = 'scale(0.97)'; }}
            onMouseUp={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
            Izinkan & Jalankan
          </button>
        </div>

        <p style={S.footer}>
          Tekan <strong>Escape</strong> untuk menolak. Tindakan hanya dieksekusi setelah kamu klik "Izinkan".
        </p>
      </div>
    </div>
  );
}
