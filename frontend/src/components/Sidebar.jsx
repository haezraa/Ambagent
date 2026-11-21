import React, { useEffect, useRef, useState } from 'react';
import SearchModal from './SearchModal.jsx';
import { IconGear } from './SettingsModal.jsx';

// ── Icons (raw SVG, thesvg.org style) ────────────────────────────────────────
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
const IconSidebarCollapse = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="16" rx="2"/><line x1="9" y1="4" x2="9" y2="20"/>
  </svg>
);
const IconSearch = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
  </svg>
);
const IconDots = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
    <circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/>
  </svg>
);
const IconPin = ({ filled = false }) => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>
  </svg>
);
const IconPencil = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>
  </svg>
);
const IconTrash = () => (  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
  </svg>
);

const S = {
  sidebar: {
    width: '248px',
    flexShrink: 0,
    height: '100%',
    alignSelf: 'stretch',
    backgroundColor: 'var(--bg-sidebar)',
    borderRight: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  footer: {
    marginTop: 'auto',
    borderTop: '1px solid rgba(255,255,255,0.08)',
    padding: '10px 12px',
    flexShrink: 0,
  },
  settingsBtn: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: '9px',
    background: 'transparent',
    border: '1px solid transparent',
    borderRadius: '8px',
    padding: '8px 10px',
    color: 'var(--text-muted)',
    fontSize: '12.5px',
    fontWeight: 600,
    fontFamily: 'inherit',
    cursor: 'pointer',
    textAlign: 'left',
  },
  brand: {
    // Left padding smaller so the logo sits flush left, with the search button
    // pushed to the far right edge.
    padding: '16px 16px 14px 12px',
    borderBottom: '1px solid var(--border)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
  },
  logo: { height: '22px', width: 'auto', objectFit: 'contain', display: 'block' },
  brandActions: { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 },
  searchBtn: {
    flexShrink: 0,
    width: '30px',
    height: '30px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'transparent',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    color: 'var(--text-muted)',
    cursor: 'pointer',
    padding: 0,
    transition: 'background 0.15s, color 0.15s, border-color 0.15s',
  },
  newBtn: {
    margin: '12px',
    padding: '10px 12px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '7px',
    backgroundColor: 'var(--accent)',
    color: 'var(--on-accent)',
    border: 'none',
    borderRadius: '10px',
    fontSize: '13.5px',
    fontWeight: 600,
    fontFamily: 'inherit',
    cursor: 'pointer',
    transition: 'opacity 0.15s',
  },
  listLabel: {
    padding: '10px 10px 6px',
    fontSize: '10.5px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    color: 'var(--text-muted)',
  },
  // One scroll container holds both sections, so Sematkan sits directly above
  // Riwayat instead of each list stretching to fill the sidebar.
  scroll: { flex: 1, overflowY: 'auto', padding: '0 8px 12px', minHeight: 0 },
  sectionDivider: { height: '1px', background: 'var(--border)', margin: '8px 8px 2px' },
  empty: { padding: '14px 12px', fontSize: '12.5px', color: 'var(--text-muted)', lineHeight: 1.6, textAlign: 'center' },
  item: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 8px 8px 10px',
    borderRadius: '8px',
    cursor: 'pointer',
    marginBottom: '2px',
    transition: 'background 0.12s',
  },
  itemActive: { backgroundColor: 'rgba(255,255,255,0.08)' },
  itemIcon: { flexShrink: 0, display: 'flex', color: 'var(--text-dim)' },
  itemIconActive: { color: 'var(--text-primary)' },
  itemText: {
    flex: 1,
    fontSize: '13px',
    color: 'var(--text-primary)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  itemTextMuted: { color: 'var(--text-muted)' },
  menuBtn: {
    flexShrink: 0,
    width: '24px',
    height: '24px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'transparent',
    border: 'none',
    borderRadius: '6px',
    color: 'var(--text-muted)',
    cursor: 'pointer',
    padding: 0,
  },
  menu: {
    position: 'absolute',
    top: '34px',
    right: '6px',
    zIndex: 40,
    minWidth: '168px',
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border-strong)',
    borderRadius: '10px',
    padding: '5px',
    boxShadow: '0 12px 32px rgba(0,0,0,0.55)',
    animation: 'cardSlideIn 0.12s ease-out',
  },
  menuItem: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: '9px',
    padding: '8px 10px',
    background: 'transparent',
    border: 'none',
    borderRadius: '7px',
    color: 'var(--text-primary)',
    fontSize: '12.5px',
    fontFamily: 'inherit',
    textAlign: 'left',
    cursor: 'pointer',
  },
  menuItemDanger: { color: 'var(--danger)' },
  renameInput: {
    flex: 1,
    minWidth: 0,
    background: 'var(--bg-input)',
    border: '1px solid var(--border-strong)',
    borderRadius: '6px',
    color: 'var(--text-primary)',
    fontFamily: 'inherit',
    fontSize: '13px',
    padding: '3px 6px',
    outline: 'none',
  },
  overlay: {
    position: 'fixed',
    inset: 0,
    zIndex: 1300,
    background: 'rgba(0,0,0,0.6)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
    animation: 'backdropFadeIn 0.14s ease-out',
  },
  dialog: {
    width: '100%',
    maxWidth: '380px',
    background: 'var(--bg-card)',
    border: '1px solid var(--border-strong)',
    borderRadius: '16px',
    padding: '22px',
    animation: 'cardSlideIn 0.16s ease-out',
    boxShadow: '0 24px 64px rgba(0,0,0,0.6)',
  },
  dialogTitle: { fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '8px' },
  dialogText: { fontSize: '13px', color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '20px' },
  dialogRow: { display: 'flex', justifyContent: 'flex-end', gap: '8px' },
  btnGhost: {
    padding: '8px 16px',
    background: 'transparent',
    border: '1px solid var(--border-strong)',
    borderRadius: '9px',
    color: 'var(--text-primary)',
    fontSize: '13px',
    fontFamily: 'inherit',
    cursor: 'pointer',
  },
  btnDanger: {
    padding: '8px 16px',
    background: 'var(--accent)',
    border: 'none',
    borderRadius: '9px',
    color: 'var(--on-accent)',
    fontSize: '13px',
    fontWeight: 600,
    fontFamily: 'inherit',
    cursor: 'pointer',
  },
};

export default function Sidebar({
  sessions, activeId, onNewChat, onSelectSession,
  onRenameSession, onTogglePin, onDeleteSession, onSearchSessions, onCollapse,
  onOpenSettings,
}) {
  const [menuId, setMenuId] = useState(null);
  const [hoveredId, setHoveredId] = useState(null);
  const [renamingId, setRenamingId] = useState(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [confirmId, setConfirmId] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const rootRef = useRef(null);

  // Close the dropdown on any outside click.
  useEffect(() => {
    if (!menuId) return undefined;
    const onDocDown = (e) => {
      if (!rootRef.current?.contains(e.target)) setMenuId(null);
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [menuId]);

  // Ctrl+K / ⌘K opens the history search from anywhere in the app.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const pinned = sessions.filter((s) => s.is_pinned);
  const rest = sessions.filter((s) => !s.is_pinned);

  const startRename = (s) => {
    setMenuId(null);
    setRenamingId(s.id);
    setDraftTitle(s.title);
  };

  const commitRename = () => {
    const title = draftTitle.trim();
    if (renamingId && title) onRenameSession(renamingId, title);
    setRenamingId(null);
    setDraftTitle('');
  };

  const renderItem = (s) => {
    const isActive = s.id === activeId;
    const isHovered = s.id === hoveredId;
    const isMenuOpen = menuId === s.id;
    const isRenaming = renamingId === s.id;

    return (
      <div
        key={s.id}
        style={{
          ...S.item,
          ...(isActive ? S.itemActive : {}),
          ...(isHovered && !isActive ? { backgroundColor: 'rgba(255,255,255,0.05)' } : {}),
        }}
        onClick={() => { if (!isRenaming) onSelectSession(s.id); }}
        onMouseEnter={() => setHoveredId(s.id)}
        onMouseLeave={() => setHoveredId(null)}
      >
        <span style={{ ...S.itemIcon, ...(isActive ? S.itemIconActive : {}) }}>
          {s.is_pinned ? <IconPin filled /> : <IconChat />}
        </span>

        {isRenaming ? (
          <input
            style={S.renameInput}
            value={draftTitle}
            autoFocus
            onChange={(e) => setDraftTitle(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
              if (e.key === 'Escape') { e.preventDefault(); setRenamingId(null); }
            }}
          />
        ) : (
          <span
            style={{ ...S.itemText, ...(isActive ? {} : S.itemTextMuted) }}
            title={s.title}
            onDoubleClick={() => startRename(s)}
          >
            {s.title}
          </span>
        )}

        {!isRenaming && (
          <button
            style={{ ...S.menuBtn, opacity: isHovered || isMenuOpen ? 1 : 0 }}
            onClick={(e) => { e.stopPropagation(); setMenuId(isMenuOpen ? null : s.id); }}
            title="Opsi lain"
            aria-label="Opsi lain"
          >
            <IconDots />
          </button>
        )}

        {isMenuOpen && (
          <div style={S.menu} onClick={(e) => e.stopPropagation()}>
            <button
              style={S.menuItem}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.07)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
              onClick={() => startRename(s)}
            >
              <IconPencil /> Ubah nama
            </button>
            <button
              style={S.menuItem}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.07)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
              onClick={() => { setMenuId(null); onTogglePin(s.id, !s.is_pinned); }}
            >
              <IconPin filled={s.is_pinned} /> {s.is_pinned ? 'Lepas sematan' : 'Sematkan'}
            </button>
            <button
              style={{ ...S.menuItem, ...S.menuItemDanger }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(239,68,68,0.12)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
              onClick={() => { setMenuId(null); setConfirmId(s.id); }}
            >
              <IconTrash /> Hapus
            </button>
          </div>
        )}
      </div>
    );
  };

  const confirmSession = sessions.find((s) => s.id === confirmId) || null;

  return (
    <aside style={S.sidebar} ref={rootRef}>
      {/* Logo already contains the wordmark — no extra text */}
      <div style={S.brand}>
        <img src="/ambagent-logo.svg" alt="Ambagent" style={S.logo} />
        <div style={S.brandActions}>
          <button
            style={S.searchBtn}
            onClick={() => setSearchOpen(true)}
            title="Cari obrolan (Ctrl+K)"
            aria-label="Cari obrolan"
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
              e.currentTarget.style.color = 'var(--text-primary)';
              e.currentTarget.style.borderColor = 'var(--border-strong)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.color = 'var(--text-muted)';
              e.currentTarget.style.borderColor = 'var(--border)';
            }}
          >
            <IconSearch />
          </button>
          <button
            style={S.searchBtn}
            onClick={onCollapse}
            title="Sembunyikan sidebar"
            aria-label="Sembunyikan sidebar"
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
              e.currentTarget.style.color = 'var(--text-primary)';
              e.currentTarget.style.borderColor = 'var(--border-strong)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.color = 'var(--text-muted)';
              e.currentTarget.style.borderColor = 'var(--border)';
            }}
          >
            <IconSidebarCollapse />
          </button>
        </div>
      </div>

      <button
        style={S.newBtn}
        onClick={onNewChat}
        onMouseEnter={(e) => { e.currentTarget.style.opacity = '0.88'; }}
        onMouseLeave={(e) => { e.currentTarget.style.opacity = '1'; }}
      >
        <IconPlus /> New Chat
      </button>

      <div style={S.scroll}>
        {pinned.length > 0 && (
          <>
            <div style={S.listLabel}>Sematkan</div>
            <div>{pinned.map(renderItem)}</div>
            <div style={S.sectionDivider} />
          </>
        )}

        {sessions.length > 0 && <div style={S.listLabel}>Riwayat</div>}
        <div>
          {sessions.length === 0 ? (
            <div style={S.empty}>Belum ada riwayat chat.<br />Klik "New Chat" untuk mulai.</div>
          ) : rest.length === 0 ? (
            <div style={S.empty}>Semua obrolan disematkan.</div>
          ) : (
            rest.map(renderItem)
          )}
        </div>
      </div>

      {/* Footer kiri bawah: Pengaturan */}
      <div style={S.footer}>
        <button
          style={S.settingsBtn}
          onClick={onOpenSettings}
          title="Pengaturan aplikasi"
          aria-label="Pengaturan"
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'rgba(255,255,255,0.06)';
            e.currentTarget.style.color = 'var(--text-primary)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'transparent';
            e.currentTarget.style.color = 'var(--text-muted)';
          }}
        >
          <IconGear size={15} />
          Pengaturan
        </button>
      </div>

      {/* Delete confirmation */}
      {confirmSession && (
        <div style={S.overlay} onClick={() => setConfirmId(null)} role="dialog" aria-modal="true">
          <div style={S.dialog} onClick={(e) => e.stopPropagation()}>
            <div style={S.dialogTitle}>Hapus obrolan ini?</div>
            <div style={S.dialogText}>
              "{confirmSession.title}" beserta seluruh riwayat pesannya akan dihapus permanen.
              Tindakan ini tidak bisa dibatalkan.
            </div>
            <div style={S.dialogRow}>
              <button
                style={S.btnGhost}
                onClick={() => setConfirmId(null)}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.06)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
              >
                Batal
              </button>
              <button
                style={S.btnDanger}
                onClick={() => { onDeleteSession(confirmSession.id); setConfirmId(null); }}
                onMouseEnter={(e) => { e.currentTarget.style.opacity = '0.85'; }}
                onMouseLeave={(e) => { e.currentTarget.style.opacity = '1'; }}
              >
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ctrl+K history search */}
      {searchOpen && (
        <SearchModal
          onClose={() => setSearchOpen(false)}
          onSearch={onSearchSessions}
          onSelect={onSelectSession}
        />
      )}
    </aside>
  );
}
