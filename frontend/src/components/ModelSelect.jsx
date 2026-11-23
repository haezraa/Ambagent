import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  SELECT_STYLES, SelectTrigger, SelectSearchField, SelectOptionRow, usePanelPlacement,
} from './CustomSelect.jsx';

/**
 * Searchable model combobox (Dark Monochrome).
 *
 * A dependency-free replacement for a native `<select>` when the list holds
 * hundreds of ids (OpenRouter & friends): filter-as-you-type, arrow-key
 * navigation, and a permanent "Custom model ID…" escape hatch.
 *
 * Built on the `CustomSelect` style tokens + primitives, so it matches every
 * other dropdown in the app exactly (height, padding, colours, animation).
 *
 * SSR-safe: no browser API is touched during render, so `renderToStaticMarkup`
 * works. `initialOpen` / `initialQuery` are test seams (same idea as
 * ProviderIcon's `initialIdx`) that let the selftest render the open panel.
 */

/** Sentinel value the panel uses for "type the model id myself". */
export const CUSTOM_MODEL_OPTION = '__custom__';

const SEARCH_PLACEHOLDER = 'Cari model (mis. gpt, claude, llama, :free)...';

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
  const up = usePanelPlacement(open, rootRef);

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

  const close = () => { setOpen(false); setQuery(''); setHighlight(0); };

  const choose = (item) => {
    if (!item) return;
    if (item.kind === 'custom') onSelectCustomMode?.();
    else onChange?.(item.id);
    close();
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
      close();
      return;
    }
    if (e.key === 'Tab' && open) close();
  };

  const isSelected = (item) => {
    if (item.kind === 'custom') return isCustomMode;
    if (item.kind === 'use-query') return !isCustomMode && item.id === value;
    return !isCustomMode && item.id === value;
  };

  return (
    <div style={SELECT_STYLES.root} ref={rootRef} data-model-select="true">
      <SelectTrigger
        open={open}
        disabled={disabled}
        text={displayText}
        placeholder={!active && !value && !isCustomMode}
        ariaLabel={`Pilih model — ${displayText}`}
        title={value || displayText}
        onClick={() => { if (!disabled) setOpen((o) => !o); }}
        onKeyDown={onKeyDown}
      />

      {open && (
        <div style={{ ...SELECT_STYLES.panel, ...(up ? SELECT_STYLES.panelUp : {}) }} role="presentation" data-model-select-panel="true" data-panel-up={up ? 'true' : 'false'}>
          <SelectSearchField
            query={query}
            placeholder={SEARCH_PLACEHOLDER}
            ariaLabel="Cari model"
            onChange={(v) => { setQuery(v); setHighlight(0); }}
            onKeyDown={onKeyDown}
            inputRef={inputRef}
            onClear={() => { setQuery(''); setHighlight(0); inputRef.current?.focus(); }}
          />

          {query.trim() && (
            <div style={SELECT_STYLES.countLine}>{filtered.length} dari {norm.length} model</div>
          )}

          <div style={SELECT_STYLES.list} role="listbox" ref={listRef} aria-label="Daftar model">
            {items.length === 0 && <div style={SELECT_STYLES.empty}>Tidak ada model cocok</div>}
            {items.map((item, i) => (
              <SelectOptionRow
                key={`${item.kind}:${item.id}`}
                index={i}
                label={item.label}
                hint={item.kind === 'model' ? '' : 'manual'}
                mono={item.kind !== 'custom'}
                title={item.id}
                selected={isSelected(item)}
                active={i === activeIdx}
                onClick={() => choose(item)}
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
