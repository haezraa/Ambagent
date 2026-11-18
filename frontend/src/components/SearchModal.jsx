import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

// ── Icons (raw SVG, thesvg.org style) ────────────────────────────────────────
const IconSearch = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
  </svg>
);
const IconChat = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
  </svg>
);
const IconPin = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>
  </svg>
);

const S = {
  overlay: {
    position: 'fixed',
    inset: 0,
    zIndex: 1350,
    background: 'rgba(0,0,0,0.66)',
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'center',
    padding: '11vh 24px 24px',
    animation: 'backdropFadeIn 0.14s ease-out',
  },
  card: {
    width: '100%',
    maxWidth: '560px',
    background: 'var(--bg-card)',
    border: '1px solid var(--border-strong)',
    borderRadius: '14px',
    boxShadow: '0 24px 64px rgba(0,0,0,0.65)',
    overflow: 'hidden',
    animation: 'cardSlideIn 0.16s ease-out',
    display: 'flex',
    flexDirection: 'column',
    maxHeight: '70vh',
  },
  inputRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '14px 16px',
    borderBottom: '1px solid var(--border)',
    color: 'var(--text-muted)',
  },
  input: {
    flex: 1,
    minWidth: 0,
    background: 'transparent',
    border: 'none',
    outline: 'none',
    color: 'var(--text-primary)',
    fontFamily: 'inherit',
    fontSize: '14.5px',
  },
  escChip: {
    flexShrink: 0,
    fontSize: '10.5px',
    fontFamily: 'var(--font-mono)',
    color: 'var(--text-dim)',
    border: '1px solid var(--border)',
    borderRadius: '5px',
    padding: '2px 6px',
  },
  results: { overflowY: 'auto', padding: '6px', minHeight: 0 },
  sectionLabel: {
    padding: '8px 10px 4px',
    fontSize: '10.5px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    color: 'var(--text-muted)',
  },
  row: {
    width: '100%',
    display: 'flex',
    alignItems: 'flex-start',
    gap: '10px',
    padding: '9px 10px',
    background: 'transparent',
    border: 'none',
    borderRadius: '8px',
    color: 'var(--text-primary)',
    fontFamily: 'inherit',
    textAlign: 'left',
    cursor: 'pointer',
  },
  rowIcon: { flexShrink: 0, marginTop: '2px', color: 'var(--text-dim)', display: 'flex' },
  rowBody: { flex: 1, minWidth: 0 },
  rowTitle: {
    fontSize: '13.5px',
    color: 'var(--text-primary)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  rowSnippet: {
    fontSize: '12px',
    color: 'var(--text-muted)',
    marginTop: '2px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  rowMeta: { flexShrink: 0, fontSize: '11px', color: 'var(--text-dim)', marginTop: '2px' },
  empty: {
    padding: '28px 16px',
    textAlign: 'center',
    fontSize: '13px',
    color: 'var(--text-muted)',
    lineHeight: 1.7,
  },
  highlight: { color: 'var(--accent)', fontWeight: 600 },
};

/** Escape a string for safe use inside a RegExp. */
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Split text around the query so the match can be emphasised. */
function Highlight({ text, query }) {
  const q = query.trim();
  if (!q || !text) return <>{text}</>;

  const parts = String(text).split(new RegExp(`(${escapeRe(q)})`, 'ig'));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === q.toLowerCase()
          ? <span key={i} style={S.highlight}>{part}</span>
          : <React.Fragment key={i}>{part}</React.Fragment>
      )}
    </>
  );
}

function relativeTime(value) {
  if (!value) return '';
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return '';
  const mins = Math.floor((Date.now() - then) / 60000);
  if (mins < 1) return 'baru saja';
  if (mins < 60) return `${mins} mnt`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} hr`;
  return new Date(value).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

/**
 * Ctrl+K history search — queries the backend (title + message content) and
 * opens the selected session.
 *
 * @param {{
 *   onClose: () => void,
 *   onSearch: (query: string) => Promise<Array>,
 *   onSelect: (sessionId: string) => void,
 * }} props
 */
export default function SearchModal({ onClose, onSearch, onSelect }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  // Focus the field the moment the modal opens.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Debounced server-side search — an empty query loads the recent list.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      const rows = await onSearch(query);
      if (cancelled) return;
      setResults(Array.isArray(rows) ? rows : []);
      setCursor(0);
      setLoading(false);
    }, query.trim() ? 180 : 0);

    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, onSearch]);

  const { pinned, rest } = useMemo(() => ({
    pinned: results.filter((s) => s.is_pinned),
    rest  : results.filter((s) => !s.is_pinned),
  }), [results]);

  // Flat order must match what is rendered, so arrow keys walk the same list.
  const ordered = useMemo(() => [...pinned, ...rest], [pinned, rest]);

  const choose = useCallback((id) => {
    onSelect(id);
    onClose();
  }, [onSelect, onClose]);

  const handleKeyDown = useCallback((e) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => (ordered.length ? (c + 1) % ordered.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => (ordered.length ? (c - 1 + ordered.length) % ordered.length : 0));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const picked = ordered[cursor];
      if (picked) choose(picked.id);
    }
  }, [ordered, cursor, choose, onClose]);

  // Keep the highlighted row in view while arrowing through results.
  useEffect(() => {
    const el = listRef.current?.querySelector('[data-active="true"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [cursor, results]);

  const renderRow = (s) => {
    const idx = ordered.findIndex((x) => x.id === s.id);
    const isActive = idx === cursor;

    return (
      <button
        key={s.id}
        data-active={isActive ? 'true' : 'false'}
        style={{
          ...S.row,
          ...(isActive ? { background: 'rgba(255,255,255,0.08)' } : {}),
        }}
        onMouseEnter={() => setCursor(idx)}
        onClick={() => choose(s.id)}
      >
        <span style={S.rowIcon}>{s.is_pinned ? <IconPin /> : <IconChat />}</span>
        <span style={S.rowBody}>
          <span style={S.rowTitle}><Highlight text={s.title} query={query} /></span>
          {s.snippet && (
            <span style={S.rowSnippet}><Highlight text={s.snippet} query={query} /></span>
          )}
        </span>
        <span style={S.rowMeta}>{relativeTime(s.updated_at)}</span>
      </button>
    );
  };

  return (
    <div
      style={S.overlay}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-label="Cari obrolan"
    >
      <div style={S.card}>
        <div style={S.inputRow}>
          <IconSearch size={16} />
          <input
            ref={inputRef}
            style={S.input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Cari obrolan berdasarkan judul atau isi pesan..."
            aria-label="Kata kunci pencarian"
          />
          <span style={S.escChip}>ESC</span>
        </div>

        <div style={S.results} ref={listRef}>
          {loading && results.length === 0 && (
            <div style={S.empty}>Mencari...</div>
          )}

          {!loading && results.length === 0 && (
            <div style={S.empty}>
              {query.trim()
                ? <>Tidak ada obrolan yang cocok dengan <strong>"{query.trim()}"</strong>.</>
                : <>Belum ada riwayat obrolan.<br />Mulai chat baru untuk melihatnya di sini.</>}
            </div>
          )}

          {pinned.length > 0 && <div style={S.sectionLabel}>Disematkan</div>}
          {pinned.map(renderRow)}

          {pinned.length > 0 && rest.length > 0 && <div style={{ height: '1px', background: 'var(--border)', margin: '6px 8px' }} />}
          {rest.length > 0 && pinned.length > 0 && <div style={S.sectionLabel}>Riwayat</div>}
          {rest.map(renderRow)}
        </div>
      </div>
    </div>
  );
}
