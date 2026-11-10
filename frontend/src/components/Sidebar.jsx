import React, { useState } from 'react';

// SVG icons inline (dari thesvg.org standar)
const IconPlus = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
  </svg>
);
const IconChat = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
  </svg>
);
const IconTrash = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
  </svg>
);

const S = {
  sidebar: {
    width: '240px',
    flexShrink: 0,
    backgroundColor: 'var(--bg-sidebar)',
    borderRight: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  brand: {
    padding: '18px 16px 14px',
    borderBottom: '1px solid var(--border)',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
  brandLogo: {
    width: '30px',
    height: '30px',
    borderRadius: '8px',
    backgroundColor: 'var(--coral)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  brandName: {
    fontSize: '16px',
    fontWeight: 700,
    color: 'var(--cream)',
    letterSpacing: '-0.3px',
  },
  newBtn: {
    margin: '12px',
    padding: '9px 14px',
    backgroundColor: 'var(--coral)',
    color: '#fff',
    border: 'none',
    borderRadius: '8px',
    fontSize: '13.5px',
    fontWeight: 600,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '7px',
    transition: 'background 0.15s, transform 0.1s',
    fontFamily: 'inherit',
  },
  listLabel: {
    padding: '6px 16px 4px',
    fontSize: '10.5px',
    fontWeight: 600,
    letterSpacing: '0.08em',
    textTransform: 'uppercase',
    color: 'var(--cream-muted)',
  },
  list: {
    flex: 1,
    overflowY: 'auto',
    padding: '4px 8px 12px',
  },
  item: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 10px',
    borderRadius: '7px',
    cursor: 'pointer',
    transition: 'background 0.15s',
    marginBottom: '2px',
    minWidth: 0,
  },
  itemActive: {
    backgroundColor: 'rgba(244, 237, 224, 0.1)',
  },
  itemText: {
    flex: 1,
    fontSize: '13px',
    color: 'var(--cream)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  itemTextMuted: {
    color: 'var(--cream-muted)',
  },
  deleteBtn: {
    flexShrink: 0,
    background: 'none',
    border: 'none',
    color: 'var(--cream-muted)',
    cursor: 'pointer',
    padding: '2px',
    display: 'flex',
    alignItems: 'center',
    opacity: 0,
    transition: 'opacity 0.15s',
    borderRadius: '4px',
  },
  empty: {
    padding: '20px 16px',
    fontSize: '12.5px',
    color: 'var(--cream-muted)',
    textAlign: 'center',
    lineHeight: 1.6,
  },
};

export default function Sidebar({ sessions, activeId, onNewChat, onSelectSession, onDeleteSession }) {
  const [hoveredId, setHoveredId] = useState(null);

  return (
    <aside style={S.sidebar}>
      {/* Brand */}
      <div style={S.brand}>
        <div style={S.brandLogo}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>
          </svg>
        </div>
        <span style={S.brandName}>Ambagent</span>
      </div>

      {/* New Chat button */}
      <button
        style={S.newBtn}
        onClick={onNewChat}
        onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--coral-dark)'; }}
        onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--coral)'; }}
        onMouseDown={(e) => { e.currentTarget.style.transform = 'scale(0.97)'; }}
        onMouseUp={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
      >
        <IconPlus /> New Chat
      </button>

      {/* Session list */}
      {sessions.length > 0 && (
        <div style={S.listLabel}>Riwayat</div>
      )}
      <div style={S.list}>
        {sessions.length === 0 ? (
          <div style={S.empty}>Belum ada riwayat chat.<br />Klik "New Chat" untuk mulai.</div>
        ) : (
          sessions.map((s) => {
            const isActive = s.id === activeId;
            const isHovered = s.id === hoveredId;
            return (
              <div
                key={s.id}
                style={{
                  ...S.item,
                  ...(isActive ? S.itemActive : {}),
                  ...(isHovered && !isActive ? { backgroundColor: 'rgba(244,237,224,0.05)' } : {}),
                }}
                onClick={() => onSelectSession(s.id)}
                onMouseEnter={() => setHoveredId(s.id)}
                onMouseLeave={() => setHoveredId(null)}
              >
                <span style={{ color: isActive ? 'var(--coral)' : 'var(--cream-muted)', flexShrink: 0 }}>
                  <IconChat />
                </span>
                <span style={{ ...S.itemText, ...(isActive ? {} : S.itemTextMuted) }}>
                  {s.title}
                </span>
                <button
                  style={{ ...S.deleteBtn, opacity: isHovered ? 1 : 0 }}
                  onClick={(e) => { e.stopPropagation(); onDeleteSession(s.id); }}
                  title="Hapus sesi"
                >
                  <IconTrash />
                </button>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
