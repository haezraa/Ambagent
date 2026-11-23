import React, { useEffect, useMemo, useRef, useState } from 'react';

/**
 * CustomSelect — the project-wide dropdown (Dark Monochrome).
 *
 * A dependency-free replacement for the native `<select>`: trigger button +
 * floating popover, optional search, arrow-key navigation. `ModelSelect`
 * (the LLM catalogue picker) is built on the same tokens and primitives, so
 * both share height, padding, colours and chevron animation exactly.
 *
 * SSR-safe: nothing touches `window`/`document` during render, so
 * `renderToStaticMarkup` works. `initialOpen` / `initialQuery` are test seams.
 *
 * Project rule: never render a native `<select>` in this app — use this
 * component (or `ModelSelect` for the LLM model catalogue).
 */

export const SELECT_PANEL_MAX_HEIGHT = 280;
/** Search appears automatically above this option count (`searchable="auto"`). */
export const SELECT_SEARCH_THRESHOLD = 8;

// ── Shared style tokens (ModelSelect imports these) ───────────────────────────
export const SELECT_STYLES = {
  root: { position: 'relative', flex: 1, minWidth: 0, display: 'flex' },
  trigger: {
    display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0,
    background: '#141416', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '8px',
    padding: '9px 12px', color: 'var(--text-primary)', fontFamily: 'inherit',
    fontSize: '12.5px', lineHeight: '16px', textAlign: 'left', cursor: 'pointer',
  },
  triggerOpen: { border: '1px solid rgba(255,255,255,0.28)' },
  triggerDisabled: { opacity: 0.45, cursor: 'not-allowed' },
  triggerText: {
    flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
  },
  triggerPlaceholder: { color: 'var(--text-muted)' },
  chevron: { display: 'flex', color: 'var(--text-muted)', flexShrink: 0 },
  panel: {
    position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, zIndex: 1400,
    background: '#18181b', border: '1px solid rgba(255,255,255,0.14)', borderRadius: '8px',
    boxShadow: '0 18px 44px rgba(0,0,0,0.55)', display: 'flex', flexDirection: 'column',
    maxHeight: `${SELECT_PANEL_MAX_HEIGHT}px`, overflow: 'hidden',
  },
  // Not enough room below the trigger: the popover hangs upward instead.
  panelUp: { top: 'auto', bottom: 'calc(100% + 6px)' },
  searchWrap: {
    position: 'sticky', top: 0, zIndex: 1, display: 'flex', alignItems: 'center', gap: '7px',
    padding: '9px 10px', background: '#18181b', borderBottom: '1px solid rgba(255,255,255,0.08)',
  },
  searchIcon: { display: 'flex', color: 'var(--text-dim)', flexShrink: 0 },
  searchInput: {
    flex: 1, minWidth: 0, background: 'transparent', border: 'none', outline: 'none',
    color: 'var(--text-primary)', fontFamily: 'inherit', fontSize: '12.5px',
  },
  clearBtn: {
    background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer',
    padding: '0 2px', fontSize: '14px', lineHeight: 1, flexShrink: 0,
  },
  countLine: {
    padding: '5px 10px', fontSize: '10.5px', color: 'var(--text-muted)',
    borderBottom: '1px solid rgba(255,255,255,0.06)', background: '#18181b',
  },
  list: { flex: 1, minHeight: 0, overflowY: 'auto', padding: '4px' },
  item: {
    display: 'flex', alignItems: 'center', gap: '8px', width: '100%',
    background: 'transparent', border: 'none', borderRadius: '6px', padding: '6px 8px',
    color: 'var(--text-primary)', fontFamily: 'inherit', fontSize: '12px',
    textAlign: 'left', cursor: 'pointer',
  },
  itemSelected: { background: 'rgba(255,255,255,0.1)' },
  itemActive: { background: 'rgba(255,255,255,0.08)' },
  itemText: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '1px' },
  itemLabel: {
    minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
  },
  itemSub: {
    fontSize: '10.5px', color: 'var(--text-muted)', whiteSpace: 'normal', lineHeight: 1.35,
  },
  itemHint: {
    fontSize: '9.5px', letterSpacing: '0.06em', textTransform: 'uppercase',
    color: 'var(--text-muted)', flexShrink: 0,
  },
  check: { display: 'flex', color: 'var(--text-primary)', flexShrink: 0 },
  empty: { padding: '14px 10px', fontSize: '12px', color: 'var(--text-muted)', textAlign: 'center' },
};

// ── Icons ─────────────────────────────────────────────────────────────────────
export const SelectChevron = ({ open }) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
    strokeLinecap="round" strokeLinejoin="round"
    style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }}>
    <polyline points="6 9 12 15 18 9" />
  </svg>
);
export const SelectSearchIcon = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="7" />
    <line x1="16.5" y1="16.5" x2="21" y2="21" />
  </svg>
);
export const SelectCheckIcon = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"
    strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

// ── Pure helpers (exported: the selftest asserts these rules) ────────────────

/** `['a']` / `[{ value, label, description }]` → `[{ value, label, description }]`. */
export function normalizeOptions(options) {
  const out = [];
  const seen = new Set();
  for (const o of options || []) {
    const value = typeof o === 'string' || typeof o === 'number' ? o : o?.value;
    if (value === undefined || value === null || value === '') continue;
    const key = String(value);
    if (seen.has(key)) continue;
    seen.add(key);
    const label = typeof o === 'object' && o?.label !== undefined ? o.label : key;
    out.push({ value, label: String(label), description: (typeof o === 'object' && o?.description) || '' });
  }
  return out;
}

export const sameOptionValue = (a, b) => String(a) === String(b);

/** Case-insensitive substring match on label, description or value. */
export function filterOptions(options, query) {
  const q = String(query || '').trim().toLowerCase();
  const list = options || [];
  if (!q) return list;
  return list.filter((o) => {
    const label = String(o?.label ?? o?.value ?? '').toLowerCase();
    const value = String(o?.value ?? '').toLowerCase();
    const description = String(o?.description ?? '').toLowerCase();
    return label.includes(q) || value.includes(q) || description.includes(q);
  });
}

/** `searchable: 'auto'` → search only when the list is long enough to need it. */
export function shouldShowSearch(searchable, optionCount) {
  if (searchable === 'auto' || searchable === undefined) return optionCount > SELECT_SEARCH_THRESHOLD;
  return Boolean(searchable);
}

/** Wrap-around keyboard highlight movement. */
export function nextHighlight(current, delta, length) {
  if (!length) return -1;
  const base = Math.min(Math.max(current, 0), length - 1);
  return (base + delta + length) % length;
}

// ── Placement: flip the popover up when the space below is tight ─────────────
export function usePanelPlacement(open, rootRef) {
  const [up, setUp] = useState(false);
  useEffect(() => {
    if (!open) { setUp(false); return; }
    if (typeof window === 'undefined') return;
    const el = rootRef.current;
    if (!el || typeof el.getBoundingClientRect !== 'function') return;
    const rect = el.getBoundingClientRect();
    const below = (window.innerHeight || 0) - rect.bottom;
    setUp(below < SELECT_PANEL_MAX_HEIGHT + 24 && rect.top > below);
  }, [open, rootRef]);
  return up;
}

// ── Shared primitives (used by ModelSelect too) ──────────────────────────────
export function SelectTrigger({
  open, disabled = false, text, title, ariaLabel, onClick, onKeyDown, placeholder = false, style,
}) {
  return (
    <button
      type="button"
      style={{
        ...SELECT_STYLES.trigger,
        ...(open ? SELECT_STYLES.triggerOpen : {}),
        ...(disabled ? SELECT_STYLES.triggerDisabled : {}),
        ...style,
      }}
      onClick={onClick}
      onKeyDown={onKeyDown}
      disabled={disabled}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-label={ariaLabel || text}
      title={title || text}
    >
      <span style={{ ...SELECT_STYLES.triggerText, ...(placeholder ? SELECT_STYLES.triggerPlaceholder : {}) }}>
        {text}
      </span>
      <span style={SELECT_STYLES.chevron}><SelectChevron open={open} /></span>
    </button>
  );
}

export function SelectSearchField({ query, placeholder, onChange, onKeyDown, inputRef, onClear, ariaLabel }) {
  return (
    <div style={SELECT_STYLES.searchWrap}>
      <span style={SELECT_STYLES.searchIcon} aria-hidden="true"><SelectSearchIcon /></span>
      <input
        ref={inputRef}
        style={SELECT_STYLES.searchInput}
        value={query}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {query ? (
        <button type="button" style={SELECT_STYLES.clearBtn} aria-label="Hapus pencarian" onClick={onClear}>
          &times;
        </button>
      ) : null}
    </div>
  );
}

export function SelectOptionRow({
  index, label, description, hint, selected, active, mono = false, title,
  onClick, onMouseEnter, onMouseDown,
}) {
  return (
    <button
      type="button"
      data-idx={index}
      role="option"
      aria-selected={selected}
      style={{
        ...SELECT_STYLES.item,
        ...(mono ? { fontFamily: 'var(--font-mono)' } : {}),
        ...(selected ? SELECT_STYLES.itemSelected : {}),
        ...(active ? SELECT_STYLES.itemActive : {}),
      }}
      onMouseEnter={onMouseEnter}
      onMouseDown={onMouseDown}
      onClick={onClick}
      title={title || (description ? `${label} — ${description}` : label)}
    >
      <span style={SELECT_STYLES.itemText}>
        <span style={SELECT_STYLES.itemLabel}>{label}</span>
        {description ? <span style={SELECT_STYLES.itemSub}>{description}</span> : null}
      </span>
      {hint ? <span style={SELECT_STYLES.itemHint}>{hint}</span> : null}
      {selected ? <span style={SELECT_STYLES.check} aria-hidden="true"><SelectCheckIcon /></span> : null}
    </button>
  );
}

// ── Component ────────────────────────────────────────────────────────────────
export default function CustomSelect({
  options = [],
  value,
  onChange,
  searchable = 'auto',
  searchPlaceholder = 'Cari opsi...',
  placeholder = 'Pilih opsi',
  disabled = false,
  ariaLabel,
  initialOpen = false,
  initialQuery = '',
}) {
  const opts = useMemo(() => normalizeOptions(options), [options]);
  const [open, setOpen] = useState(initialOpen);
  const [query, setQuery] = useState(initialQuery);
  const [highlight, setHighlight] = useState(0);

  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const up = usePanelPlacement(open, rootRef);

  const withSearch = shouldShowSearch(searchable, opts.length);
  const filtered = useMemo(() => filterOptions(opts, query), [opts, query]);
  const activeIdx = filtered.length ? Math.min(highlight, filtered.length - 1) : -1;
  const selected = opts.find((o) => sameOptionValue(o.value, value));

  useEffect(() => {
    if (open && withSearch) inputRef.current?.focus();
  }, [open, withSearch]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!rootRef.current || !rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (!open || activeIdx < 0) return;
    const el = listRef.current?.querySelector(`[data-idx="${activeIdx}"]`);
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
  }, [open, activeIdx]);

  const close = () => { setOpen(false); setQuery(''); setHighlight(0); };

  const choose = (option) => {
    if (!option) return;
    onChange?.(option.value, option);
    close();
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      else setHighlight((h) => nextHighlight(h, 1, filtered.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) setOpen(true);
      else setHighlight((h) => nextHighlight(h, -1, filtered.length));
      return;
    }
    if (e.key === 'Enter') {
      if (!open) return;
      e.preventDefault();
      choose(filtered[activeIdx]);
      return;
    }
    if (e.key === 'Escape') {
      // Closed → the parent modal owns Esc. Open → swallow it here (React
      // dispatches at the root container, so the modal's window listener
      // never sees it and the modal stays open).
      if (!open) return;
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Tab' && open) close();
  };

  const triggerText = selected ? selected.label : (value === undefined || value === null || value === '' ? placeholder : String(value));

  return (
    <div style={SELECT_STYLES.root} ref={rootRef} data-custom-select="true">
      <SelectTrigger
        open={open}
        disabled={disabled}
        text={triggerText}
        placeholder={!selected}
        ariaLabel={ariaLabel || (selected ? `Pilih ${ariaLabel || placeholder} — ${selected.label}` : ariaLabel)}
        title={selected ? selected.label : triggerText}
        onClick={() => { if (!disabled) setOpen((o) => !o); }}
        onKeyDown={onKeyDown}
      />

      {open && (
        <div style={{ ...SELECT_STYLES.panel, ...(up ? SELECT_STYLES.panelUp : {}) }} data-custom-select-panel="true" data-panel-up={up ? 'true' : 'false'}>
          {withSearch && (
            <SelectSearchField
              query={query}
              placeholder={searchPlaceholder}
              ariaLabel={ariaLabel ? `Cari ${ariaLabel}` : 'Cari opsi'}
              onChange={(v) => { setQuery(v); setHighlight(0); }}
              onKeyDown={onKeyDown}
              inputRef={inputRef}
              onClear={() => { setQuery(''); setHighlight(0); inputRef.current?.focus(); }}
            />
          )}

          {withSearch && query.trim() && (
            <div style={SELECT_STYLES.countLine}>{filtered.length} dari {opts.length} opsi</div>
          )}

          <div style={SELECT_STYLES.list} role="listbox" ref={listRef} aria-label={ariaLabel || 'Daftar opsi'}>
            {filtered.length === 0 && <div style={SELECT_STYLES.empty}>Tidak ada opsi cocok</div>}
            {filtered.map((o, i) => (
              <SelectOptionRow
                key={String(o.value)}
                index={i}
                label={o.label}
                description={o.description}
                selected={sameOptionValue(o.value, value)}
                active={i === activeIdx}
                onClick={() => choose(o)}
                onMouseEnter={() => setHighlight(i)}
                onMouseDown={(e) => e.preventDefault()}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
