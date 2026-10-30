import React, { useEffect, useCallback } from 'react';

// ── Styles ─────────────────────────────────────────────────────────────────

const styles = {
  backdrop: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(0, 0, 0, 0.75)',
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
    padding: '28px 32px',
    maxWidth: '500px',
    width: '100%',
    boxShadow: '0 20px 60px rgba(0, 0, 0, 0.6)',
    animation: 'cardSlideIn 0.25s ease-out',
  },
  headerRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    marginBottom: '16px',
  },
  warningIcon: {
    fontSize: '32px',
    flexShrink: 0,
    filter: 'drop-shadow(0 0 8px rgba(210, 153, 34, 0.6))',
  },
  titleBlock: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  title: {
    fontSize: '17px',
    fontWeight: 700,
    color: 'var(--accent-amber)',
    lineHeight: 1.3,
  },
  titleSub: {
    fontSize: '12px',
    color: 'var(--text-muted)',
  },
  divider: {
    border: 'none',
    borderTop: '1px solid var(--border)',
    margin: '0 0 16px',
  },
  descriptionLabel: {
    fontSize: '11px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    color: 'var(--text-muted)',
    marginBottom: '6px',
  },
  descriptionBox: {
    background: 'rgba(210, 153, 34, 0.08)',
    border: '1px solid rgba(210, 153, 34, 0.25)',
    borderRadius: '8px',
    padding: '10px 14px',
    fontSize: '14px',
    color: 'var(--text-primary)',
    lineHeight: 1.6,
    marginBottom: '20px',
    wordBreak: 'break-word',
  },
  buttonRow: {
    display: 'flex',
    gap: '10px',
  },
  btnBase: {
    flex: 1,
    padding: '10px 0',
    borderRadius: '8px',
    border: 'none',
    fontSize: '14px',
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'opacity 0.2s, transform 0.1s',
    fontFamily: 'inherit',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
  },
  btnApprove: {
    background: 'var(--accent-green)',
    color: '#0d1117',
  },
  btnReject: {
    background: 'var(--accent-red)',
    color: '#fff',
  },
  footerNote: {
    marginTop: '14px',
    fontSize: '11.5px',
    color: 'var(--text-muted)',
    lineHeight: 1.6,
    padding: '8px 12px',
    background: 'rgba(139, 148, 158, 0.08)',
    borderRadius: '6px',
    borderLeft: '3px solid var(--border)',
  },
};

// Inject keyframe animations once into the document
if (typeof document !== 'undefined') {
  const styleId = 'approval-dialog-keyframes';
  if (!document.getElementById(styleId)) {
    const el = document.createElement('style');
    el.id = styleId;
    el.textContent = `
      @keyframes backdropFadeIn {
        from { opacity: 0; }
        to   { opacity: 1; }
      }
      @keyframes cardSlideIn {
        from { opacity: 0; transform: translateY(-16px) scale(0.97); }
        to   { opacity: 1; transform: translateY(0) scale(1); }
      }
    `;
    document.head.appendChild(el);
  }
}

// ── Component ──────────────────────────────────────────────────────────────

/**
 * ApprovalDialog — Blocking modal that asks the user to approve or reject
 * a risky action the agent wants to perform.
 *
 * @param {{
 *   approval: { requestId: string, action: string, description: string },
 *   onApprove: (requestId: string) => void,
 *   onReject: (requestId: string) => void
 * }} props
 */
export default function ApprovalDialog({ approval, onApprove, onReject }) {
  const { requestId, action, description } = approval;

  // ── Keyboard: Escape = reject ──────────────────────────────────────────
  const handleKeyDown = useCallback(
    (e) => {
      if (e.key === 'Escape') onReject(requestId);
    },
    [requestId, onReject]
  );

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  // Button hover helpers
  const handleBtnHover = (e, active) => {
    e.currentTarget.style.opacity = active ? '0.85' : '1';
    e.currentTarget.style.transform = active ? 'scale(0.98)' : 'scale(1)';
  };

  return (
    <div
      style={styles.backdrop}
      // Clicking the backdrop counts as rejection
      onClick={(e) => {
        if (e.target === e.currentTarget) onReject(requestId);
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="approval-title"
    >
      <div style={styles.card} onClick={(e) => e.stopPropagation()}>
        {/* ── Header ────────────────────────────────────────────────────── */}
        <div style={styles.headerRow}>
          <span style={styles.warningIcon}>⚠️</span>
          <div style={styles.titleBlock}>
            <h2 id="approval-title" style={styles.title}>
              Tindakan Berisiko Terdeteksi
            </h2>
            <span style={styles.titleSub}>Action: {action}</span>
          </div>
        </div>

        <hr style={styles.divider} />

        {/* ── Description ───────────────────────────────────────────────── */}
        <div style={styles.descriptionLabel}>Deskripsi Tindakan</div>
        <div style={styles.descriptionBox}>{description}</div>

        {/* ── Action Buttons ────────────────────────────────────────────── */}
        <div style={styles.buttonRow}>
          <button
            style={{ ...styles.btnBase, ...styles.btnReject }}
            onClick={() => onReject(requestId)}
            onMouseEnter={(e) => handleBtnHover(e, true)}
            onMouseLeave={(e) => handleBtnHover(e, false)}
            title="Tolak tindakan ini (Escape)"
          >
            ❌ Tolak
          </button>
          <button
            style={{ ...styles.btnBase, ...styles.btnApprove }}
            onClick={() => onApprove(requestId)}
            onMouseEnter={(e) => handleBtnHover(e, true)}
            onMouseLeave={(e) => handleBtnHover(e, false)}
            title="Izinkan tindakan ini"
          >
            ✅ Izinkan
          </button>
        </div>

        {/* ── Footer note ───────────────────────────────────────────────── */}
        <p style={styles.footerNote}>
          🛡️ Agent hanya membaca file dalam mode <strong>Read-Only</strong>.
          Tindakan ini akan tetap dicatat sebagai batasan prototype.
        </p>
      </div>
    </div>
  );
}
