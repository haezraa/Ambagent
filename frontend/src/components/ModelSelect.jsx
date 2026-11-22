import React, { useEffect, useMemo, useRef, useState } from 'react';

/**
 * Searchable model combobox (Dark Monochrome).
 *
 * A dependency-free replacement for a native `<select>` when the list holds
 * hundreds of ids (OpenRouter & friends): filter-as-you-type, arrow-key
 * navigation, and a permanent "Custom model ID…" escape hatch.
 *
 * SSR-safe: no browser API is touched during render, so `renderToStaticMarkup`
 * works. `initialOpen` / `initialQuery` are test seams (same idea as
 * ProviderIcon's `initialIdx`) that let the selftest render the open panel.
 */

/** Sentinel value the panel uses for "type the model id myself". */
export const CUSTOM_MODEL_OPTION = '__custom__';

const SEARCH_PLACEHOLDER = 'Cari model (mis. gpt, claude, llama, :free)...';

// ── Icons ─────────────────────────────────────────────────────────────────────
const IconChevron = ({ open }) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
    strokeLinecap="round" strokeLinejoin="round"
    style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }}>
    <polyline points="6 9 12 15 18 9" />
  </svg>
);
const IconSearch = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="7" />
    <line x1="16.5" y1="16.5" x2="21" y2="21" />
  </svg>
);
const IconCheck = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"
    strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

// ── Pure helpers (exported: the selftest asserts the filtering rules) ─────────

/** `['a']` or `[{ id, label }]` → `[{ id, label }]`, deduped, order kept. */
export function normalizeModels(models) {
  const out = [];
  const seen = new Set();
  for (const m of models || []) {
    const id = typeof m === 'string' ? m : m?.id;
    if (!id) continue;
    const key = String(id);
    if (seen.has(key)) continue;
    seen.add(key);
    const label = typeof m === 'string' ? m : (m?.label || key);
    out.push({ id: key, label: String(label) });
  }
  return out;
}

/** Case-insensitive substring match on id or label. Empty query keeps everything. */
export function filterModels(models, query) {
  const q = String(query || '').trim().toLowerCase();
  const list = models || [];
  if (!q) return list;
  const idOf = (m) => String(typeof m === 'string' ? m : m?.id || '').toLowerCase();
  const labelOf = (m) => String(typeof m === 'string' ? m : m?.label || m?.id || '').toLowerCase();
  return list.filter((m) => idOf(m).includes(q) || labelOf(m).includes(q));
}

/** Identity of a model list — a change means the provider switched, so reset the panel. */
export function modelsSignature(models) {
  return (models || []).map((m) => (typeof m === 'string' ? m : m?.id)).filter(Boolean).join('\u0000');
}

/**
 * Rows the panel shows, in order:
 *   filtered models → "use what I typed" (only when it matches nothing) → "Custom model ID…".
 */
export function buildModelOptions(models, query) {
  const list = normalizeModels(models);
  const filtered = filterModels(list, query);
  const typed = String(query || '').trim();
  const exact = typed
    ? list.some((m) => m.id.toLowerCase() === typed.toLowerCase())
    : true;

  const items = filtered.map((m) => ({ kind: 'model', id: m.id, label: m.label }));
  if (typed && !exact) {
    items.push({ kind: 'use-query', id: typed, label: `Gunakan "${typed}"` });
  }
  items.push({ kind: 'custom', id: CUSTOM_MODEL_OPTION, label: 'Custom model ID\u2026' });
  return { filtered, items };
}

// ── Styles ────────────────────────────────────────────────────────────────────
const S = {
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
  chevron: { display: 'flex', color: 'var(--text-muted)', flexShrink: 0 },
  panel: {
    position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, zIndex: 1400,
    background: '#18181b', border: '1px solid rgba(255,255,255,0.14)', borderRadius: '10px',
    boxShadow: '0 18px 44px rgba(0,0,0,0.55)', display: 'flex', flexDirection: 'column',
    maxHeight: '280px', overflow: 'hidden',
  },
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
    color: 'var(--text-primary)', fontFamily: 'var(--font-mono)', fontSize: '12px',
    textAlign: 'left', cursor: 'pointer',
  },
  itemSelected: { background: 'rgba(255,255,255,0.1)' },
  itemActive: { background: 'rgba(255,255,255,0.08)' },
  itemLabel: { flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  itemHint: {
    fontSize: '9.5px', letterSpacing: '0.06em', textTransform: 'uppercase',
    color: 'var(--text-muted)', flexShrink: 0,
  },
  check: { display: 'flex', color: 'var(--text-primary)', flexShrink: 0 },
  empty: { padding: '14px 10px', fontSize: '12px', color: 'var(--text-muted)', textAlign: 'center' },
};

export default function ModelSelect({
  models = [],
  value = '',
  onChange,
  isCustomMode = false,
  onSelectCustomMode,
  placeholder = 'Pilih model',
  disabled = false,
  initialOpen = false,
  initialQuery = '',
}) {
  const norm = useMemo(() => normalizeModels(models), [models]);
  const signature = useMemo(() => modelsSignature(norm), [norm]);

  const [open, setOpen] = useState(initialOpen);
  const [query, setQuery] = useState(initialQuery);
  const [highlight, setHighlight] = useState(0);
  const [sig, setSig] = useState(signature);

  // Provider switched (different model list): drop the stale query and close.
  if (sig !== signature) {
    setSig(signature);
    setOpen(false);
    setQuery('');
    setHighlight(0);
  }

  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const { filtered, items } = useMemo(() => buildModelOptions(norm, query), [norm, query]);
  const activeIdx = items.length ? Math.min(highlight, items.length - 1) : -1;

  const active = norm.find((m) => m.id === value);
  const displayText = isCustomMode
    ? (value || 'Custom model ID\u2026')
    : (active?.label || value || placeholder);

  // Focus the search box as soon as the panel opens.
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // mousedown outside the component closes the panel (not click: a click that
  // starts inside must still select).
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!rootRef.current || !rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Keep the keyboard-highlighted row inside the scroll viewport.
  useEffect(() => {
    if (!open || activeIdx < 0) return;
    const el = listRef.current?.querySelector(`[data-idx="${activeIdx}"]`);
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
  }, [open, activeIdx]);

  const choose = (item) => {
    if (!item) return;
    if (item.kind === 'custom') onSelectCustomMode?.();
    else onChange?.(item.id);
    setOpen(false);
    setQuery('');
    setHighlight(0);
  };

  const move = (delta) => {
    if (!items.length) return;
    setHighlight((h) => (Math.min(h, items.length - 1) + delta + items.length) % items.length);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true); else move(1);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) setOpen(true); else move(-1);
      return;
    }
    if (e.key === 'Enter') {
      if (!open) return;
      e.preventDefault();
      choose(items[activeIdx]);
      return;
    }
    if (e.key === 'Escape') {
      // Closed → let the parent modal handle Esc. Open → swallow it so the
      // modal behind the popover stays put (window listener never sees it).
      if (!open) return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setQuery('');
      return;
    }
    if (e.key === 'Tab' && open) setOpen(false);
  };

  const isSelected = (item) => {
    if (item.kind === 'custom') return isCustomMode;
    if (item.kind === 'use-query') return !isCustomMode && item.id === value;
    return !isCustomMode && item.id === value;
  };

  return (
    <div style={S.root} ref={rootRef} data-model-select="true">
      <button
        type="button"
        style={{ ...S.trigger, ...(open ? S.triggerOpen : {}), ...(disabled ? S.triggerDisabled : {}) }}
        onClick={() => { if (!disabled) setOpen((o) => !o); }}
        onKeyDown={onKeyDown}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Pilih model — ${displayText}`}
        title={value || displayText}
      >
        <span style={S.triggerText}>{displayText}</span>
        <span style={S.chevron}><IconChevron open={open} /></span>
      </button>

      {open && (
        <div style={S.panel} role="presentation" data-model-select-panel="true">
          <div style={S.searchWrap}>
            <span style={S.searchIcon} aria-hidden="true"><IconSearch /></span>
            <input
              ref={inputRef}
              style={S.searchInput}
              value={query}
              placeholder={SEARCH_PLACEHOLDER}
              spellCheck={false}
              autoComplete="off"
              aria-label="Cari model"
              onChange={(e) => { setQuery(e.target.value); setHighlight(0); }}
              onKeyDown={onKeyDown}
            />
            {query && (
              <button
                type="button"
                style={S.clearBtn}
                aria-label="Hapus pencarian"
                onClick={() => { setQuery(''); setHighlight(0); inputRef.current?.focus(); }}
              >
                &times;
              </button>
            )}
          </div>

          {query.trim() && (
            <div style={S.countLine}>{filtered.length} dari {norm.length} model</div>
          )}

          <div style={S.list} role="listbox" ref={listRef} aria-label="Daftar model">
            {items.length === 0 && <div style={S.empty}>Tidak ada model cocok</div>}
            {items.map((item, i) => {
              const selected = isSelected(item);
              return (
                <button
                  key={`${item.kind}:${item.id}`}
                  type="button"
                  data-idx={i}
                  role="option"
                  aria-selected={selected}
                  style={{
                    ...S.item,
                    ...(selected ? S.itemSelected : {}),
                    ...(i === activeIdx ? S.itemActive : {}),
                  }}
                  onMouseEnter={() => setHighlight(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(item)}
                  title={item.label}
                >
                  <span style={S.itemLabel}>{item.label}</span>
                  {item.kind !== 'model' && <span style={S.itemHint}>manual</span>}
                  {selected && <span style={S.check} aria-hidden="true"><IconCheck /></span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
