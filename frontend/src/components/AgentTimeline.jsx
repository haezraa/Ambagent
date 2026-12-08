import React, { useEffect, useState } from 'react';
import { buildTimeline } from '../utils/agentSteps.js';
import DiffBody from './DiffBody.jsx';

/**
 * Vertical agentic timeline: the thinking, tool calls and diff previews of one
 * assistant message, threaded on a 1px rail, ending in the final answer.
 *
 * Node shapes come from `utils/agentSteps.js`; the answer is passed in already
 * rendered so markdown/lightbox handling stays in MessageBubble.
 */

const RAIL = 'rgba(255,255,255,0.12)';
const DOT = { done: '#4ade80', running: '#ffffff', error: '#f87171', muted: '#71717a' };

/**
 * Thought rows saved before the white-label rename still carry the internal
 * engine name in MySQL; render them as the name the user sees today.
 */
const legacyEngineText = (text) => (typeof text === 'string'
  ? text.replace(/(^|\n)OpenCode agent:/g, '$1Ambagent Engine:')
  : text);

const IconChevron = ({ open }) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
       style={{ transform: open ? 'rotate(90deg)' : 'rotate(0deg)', transition: 'transform 0.15s', flexShrink: 0 }}>
    <polyline points="9 6 15 12 9 18"/>
  </svg>
);
const IconUndo = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>
  </svg>
);
const IconCheck = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12"/>
  </svg>
);

const S = {
  root: { display: 'flex', flexDirection: 'column', width: '100%', minWidth: 0 },
  row: { display: 'flex', alignItems: 'stretch', gap: '10px', minWidth: 0 },
  gutter: { position: 'relative', width: '15px', flexShrink: 0 },
  line: { position: 'absolute', left: '7px', width: '1px', background: RAIL },
  dot: {
    position: 'absolute', left: '3.5px', top: '4px', width: '8px', height: '8px', borderRadius: '50%',
    boxShadow: '0 0 0 3px var(--bg-primary)',
  },
  body: { flex: 1, minWidth: 0, paddingBottom: '14px' },
  head: { display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flexWrap: 'wrap' },
  label: { fontSize: '13px', fontWeight: 600, color: '#f4f4f5', flexShrink: 0 },
  sub: { fontSize: '12.5px', color: '#9ca3af', fontFamily: 'var(--font-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' },
  path: { fontSize: '12.5px', fontFamily: 'var(--font-mono)', color: '#60a5fa', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 },
  // The path doubles as a button that opens the file in the right-hand panel.
  pathBtn: {
    padding: 0, background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer',
    fontFamily: 'var(--font-mono)', fontSize: '12.5px', color: '#60a5fa',
  },
  badge: { fontSize: '11px', color: '#9ca3af', fontFamily: 'var(--font-mono)', background: 'rgba(255,255,255,0.05)', border: '1px solid var(--border)', borderRadius: '5px', padding: '1px 6px', flexShrink: 0 },
  restore: {
    marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0,
    background: '#222225', border: '1px solid var(--border)', borderRadius: '6px',
    color: 'var(--text-muted)', fontFamily: 'inherit', fontSize: '10.5px', padding: '3px 7px', cursor: 'pointer',
  },
  restoreDone: { color: '#3fb950', borderColor: 'rgba(63,185,80,0.3)', background: 'rgba(63,185,80,0.08)', cursor: 'default' },
  restoreError: { color: '#ef4444', borderColor: 'rgba(239,68,68,0.3)', background: 'rgba(239,68,68,0.08)', cursor: 'default' },

  thoughtBtn: {
    display: 'flex', alignItems: 'center', gap: '6px', background: 'none', border: 'none', padding: 0,
    color: 'var(--text-muted)', fontFamily: 'inherit', fontSize: '12.5px', cursor: 'pointer',
  },
  thoughtBody: {
    marginTop: '7px', padding: '9px 11px', background: '#18181b', border: '1px solid rgba(255,255,255,0.08)',
    borderRadius: '8px', color: 'var(--text-muted)', fontSize: '12.5px', lineHeight: 1.6,
    whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: '320px', overflow: 'auto',
  },
  // Assistant prose interleaved with the tool cards (intro before a Write).
  textBody: {
    color: 'var(--text-primary)', fontSize: '14px', lineHeight: 1.65,
    whiteSpace: 'pre-wrap', wordBreak: 'break-word', minWidth: 0,
  },

  term: {
    position: 'relative', marginTop: '7px', padding: '8px 10px', background: '#18181b',
    border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', cursor: 'pointer',
  },
  termRow: { display: 'flex', gap: '10px', alignItems: 'baseline' },
  termRule: { height: '1px', background: 'rgba(255,255,255,0.08)', margin: '7px 0' },
  termTag: { fontFamily: 'var(--font-mono)', fontSize: '10px', color: '#71717a', flexShrink: 0, width: '24px' },
  termIn: { fontFamily: 'var(--font-mono)', fontSize: '11.5px', color: '#e4e4e7', whiteSpace: 'pre-wrap', wordBreak: 'break-word', minWidth: 0 },
  termOut: { fontFamily: 'var(--font-mono)', fontSize: '11.5px', color: '#d4d4d8', whiteSpace: 'pre-wrap', wordBreak: 'break-word', minWidth: 0 },
  fade: { position: 'absolute', left: '1px', right: '1px', bottom: '1px', height: '24px', borderRadius: '0 0 8px 8px', background: 'linear-gradient(to bottom, rgba(24,24,27,0), #18181b)', pointerEvents: 'none' },
  err: { marginTop: '6px', fontSize: '12px', color: '#f87171', fontFamily: 'var(--font-mono)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' },

  subBtn: {
    display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px', padding: 0,
    background: 'none', border: 'none', color: '#9ca3af', fontFamily: 'inherit', fontSize: '12px', cursor: 'pointer',
  },
  subRow: { marginTop: '3px', fontSize: '12px', color: '#9ca3af' },
  time: { textAlign: 'right', fontSize: '11px', color: '#71717a', marginBottom: '5px' },
};

const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();

const formatTime = (ts) => {
  const d = ts ? new Date(ts) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
    : null;
};

const dotFor = (node, streaming) => {
  if (node.status === 'error') return DOT.error;
  if (node.status === 'running') return streaming ? DOT.running : DOT.done;
  if (node.kind === 'thought' || node.kind === 'text') return DOT.muted;
  return DOT.done;
};

function Row({ first, last, color, pulse, children }) {
  return (
    <div style={S.row}>
      <div style={S.gutter}>
        <span style={{ ...S.line, ...(first ? { top: '7px' } : null), ...(last ? { height: '7px' } : { bottom: 0 }) }} />
        <span style={{ ...S.dot, background: color, ...(pulse ? { animation: 'skeletonPulse 1.1s ease-in-out infinite' } : null) }} />
      </div>
      <div style={S.body}>{children}</div>
    </div>
  );
}

function RestoreButton({ snapshotId, onRestored }) {
  const [state, setState] = useState('idle'); // idle | loading | done | error
  if (!snapshotId) return null;

  /** POST the snapshot id; the server rewrites (or removes) the file. */
  const restore = async (e) => {
    e.stopPropagation();
    if (state !== 'idle') return;

    setState('loading');
    try {
      const res = await fetch('/api/fs/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snapshotId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || 'Gagal memulihkan file.');
      setState('done');
      onRestored?.();
    } catch (err) {
      console.error('[AgentTimeline] restore failed:', err.message);
      setState('error');
      setTimeout(() => setState('idle'), 3000);
    }
  };

  return (
    <button
      type="button"
      onClick={restore}
      disabled={state === 'loading' || state === 'done'}
      title="Pulihkan file ke kondisi sebelum perubahan"
      style={{
        ...S.restore,
        ...(state === 'done' ? S.restoreDone : {}),
        ...(state === 'error' ? S.restoreError : {}),
      }}
    >
      {state === 'done' ? <IconCheck /> : <IconUndo />}
      {state === 'loading' ? 'Memulihkan...'
        : state === 'done' ? 'Dipulihkan ✓'
        : state === 'error' ? 'Gagal'
        : 'Pulihkan'}
    </button>
  );
}

function Node({ node, streaming, first, last, onOpenFile, onRestored, uiPrefs = null }) {
  // Default expand mengikuti preferensi tampilan (Pengaturan → Storage & Tampilan).
  // `autoExpandDiff` juga dipakai harness render SSR untuk memeriksa isi
  // `DiffBody` (Write / Edit) tanpa browser; bawaannya tetap tertutup.
  const defaultOpen = node.kind === 'thought' ? uiPrefs?.autoExpandThought
    : node.kind === 'bash' ? uiPrefs?.autoExpandBash
    : (node.kind === 'write' || node.kind === 'edit' || node.kind === 'delete') ? uiPrefs?.autoExpandDiff
    : undefined;
  const [open, setOpen] = useState(defaultOpen ?? false);
  useEffect(() => { if (defaultOpen !== undefined) setOpen(defaultOpen); }, [defaultOpen]);
  const v = node.view || {};
  const row = { first, last, color: dotFor(node, streaming), pulse: node.status === 'running' && streaming };

  /** Read/Write/Edit path — clickable when a file panel is available. */
  const Path = ({ value, style = S.path }) => {
    if (!value) return <span style={style}>—</span>;
    if (!onOpenFile) return <span style={style} title={value}>{value}</span>;
    return (
      <button
        type="button"
        className="tl-path"
        style={{ ...style, ...S.pathBtn, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}
        title={`Buka ${value} di panel file`}
        onClick={(e) => { e.stopPropagation(); onOpenFile(value); }}
      >
        {value}
      </button>
    );
  };

  if (node.kind === 'thought') {
    return (
      <Row {...row} color={DOT.muted} pulse={false}>
        <button type="button" style={S.thoughtBtn} aria-expanded={open} onClick={() => setOpen((x) => !x)}>
          <IconChevron open={open} />
          Thought{node.seconds ? ` for ${node.seconds}s` : ''}
        </button>
        {open && <div style={S.thoughtBody}>{legacyEngineText(node.text) || '(kosong)'}</div>}
      </Row>
    );
  }

  if (node.kind === 'text') {
    // Assistant prose that streamed before / between tool calls: shown inline,
    // in order, so the sentence intro sits right above the Write/Edit card it
    // introduces instead of dropping to the bottom of the turn.
    return (
      <Row {...row} color={DOT.muted} pulse={false}>
        <div style={S.textBody}>{node.text || '\u00a0'}</div>
      </Row>
    );
  }

  if (node.kind === 'bash') {
    const out = node.error || v.output || (node.result ? '(tanpa output)' : 'menjalankan…');
    const text = String(out);
    const collapsible = text.split('\n').length > 5 || text.length > 300;
    return (
      <Row {...row} color={node.error ? DOT.error : row.color}>
        <div style={S.head}>
          <span style={S.label}>Bash</span>
          {v.input && <span style={S.sub} title={oneLine(v.input)}>{oneLine(v.input)}</span>}
        </div>
        <div
          style={S.term}
          role="button"
          tabIndex={0}
          aria-expanded={open}
          onClick={() => collapsible && setOpen((x) => !x)}
          onKeyDown={(e) => { if (collapsible && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setOpen((x) => !x); } }}
        >
          <div style={S.termRow}>
            <span style={S.termTag}>IN</span>
            <span style={S.termIn}>{v.input ? oneLine(v.input) : '—'}</span>
          </div>
          <div style={S.termRule} />
          <div style={{ ...S.termRow, ...(open ? null : { maxHeight: '5.6em', overflow: 'hidden' }) }}>
            <span style={S.termTag}>OUT</span>
            <span style={{ ...S.termOut, ...(node.error ? { color: '#f87171' } : null) }}>{text || '—'}</span>
          </div>
          {!open && collapsible && <span style={S.fade} />}
        </div>
      </Row>
    );
  }

  if (node.kind === 'diff') {
    return (
      <Row {...row} color={DOT.done} pulse={false} first={false} last={false}>
        <div style={S.head}>
          <span style={S.label}>Diff</span>
          <span style={S.path} title={node.diff?.filePath || node.diff?.fileName || ''}>{node.diff?.filePath || node.diff?.fileName || '—'}</span>
          <RestoreButton snapshotId={node.diff?.snapshotId} onRestored={onRestored} />
        </div>
        <DiffBody diff={node.diff} />
      </Row>
    );
  }

  // Read / Search / List: a single clean line.
  if (node.kind === 'read' || node.kind === 'search' || node.kind === 'list') {
    const target = node.kind === 'read' ? v.path : (v.query || v.path);
    return (
      <Row {...row} color={node.error ? DOT.error : row.color}>
        <div style={S.head}>
          <span style={S.label}>{node.label}</span>
          {node.kind === 'read'
            ? <Path value={target} />
            : <span style={S.sub} title={target || ''}>{target || '—'}</span>}
          {node.kind !== 'read' && v.count != null && (
            <span style={S.badge}>{v.count} {node.kind === 'search' ? 'hasil' : 'item'}</span>
          )}
          {node.error && <span style={{ ...S.sub, color: '#f87171' }}>{oneLine(node.error)}</span>}
        </div>
      </Row>
    );
  }

  // Fetch / Search web: one line with the URL or query and its outcome.
  if (node.kind === 'fetch' || node.kind === 'websearch') {
    const target = node.kind === 'fetch' ? (v.url || '—') : (v.query || '—');
    return (
      <Row {...row} color={node.error ? DOT.error : row.color}>
        <div style={S.head}>
          <span style={S.label}>{node.label}</span>
          <span style={S.sub} title={target}>{target}</span>
          {node.kind === 'websearch' && v.count != null && (
            <span style={S.badge}>{v.count} hasil</span>
          )}
          {node.kind === 'fetch' && v.status != null && !node.error && (
            <span style={S.badge}>HTTP {v.status}</span>
          )}
          {node.error && <span style={{ ...S.sub, color: '#f87171' }}>{oneLine(node.error)}</span>}
        </div>
      </Row>
    );
  }

  // Write / Edit / Delete: label + path + Pulihkan, sub-line summary, diff on demand.
  const summary = node.kind === 'write'
    ? (v.lineCount != null ? `${v.lineCount} lines` : null)
    : node.kind === 'edit'
      ? (v.added != null || v.removed != null
          ? (v.removed ? `+${v.added || 0} -${v.removed}` : `Added ${v.added || 0} lines`)
          : null)
      : null;
  const diff = v.diff;

  return (
    <Row {...row} color={node.error ? DOT.error : row.color}>
      <div style={S.head}>
        <span style={S.label}>{node.label}</span>
        <Path value={v.path} />
        <RestoreButton snapshotId={v.snapshotId} onRestored={onRestored} />
      </div>
      {node.kind === 'tool' && node.tool && <div style={S.subRow}>{node.tool}</div>}
      {summary && (
        diff
          ? (
            <button type="button" style={S.subBtn} aria-expanded={open} onClick={() => setOpen((x) => !x)}>
              <IconChevron open={open} />
              {summary}
            </button>
          )
          : <div style={S.subRow}>{summary}</div>
      )}
      {node.error && <div style={S.err}>{node.error}</div>}
      {open && diff && <DiffBody diff={diff} />}
    </Row>
  );
}

export default function AgentTimeline({ steps, diffs, createdAt, streaming = false, answer = null, onOpenFile = null, onRestored = null, uiPrefs = null }) {
  const nodes = buildTimeline(steps, diffs, streaming ? null : Date.now());
  const time = formatTime(createdAt);
  if (nodes.length === 0 && !answer) return null;

  return (
    <div style={S.root}>
      {nodes.map((node, i) => (
        <Node
          key={i}
          node={node}
          streaming={streaming}
          first={i === 0}
          last={i === nodes.length - 1 && !answer}
          onOpenFile={onOpenFile}
          onRestored={onRestored}
          uiPrefs={uiPrefs}
        />
      ))}
      {answer && (
        <div style={S.row}>
          <div style={S.gutter}>
            <span style={{ ...S.line, ...(nodes.length === 0 ? { top: '7px' } : null), height: '7px' }} />
            <span style={{ ...S.dot, background: DOT.muted }} />
          </div>
          <div style={{ ...S.body, paddingBottom: 0 }}>
            {time && <div style={S.time}>{time}</div>}
            {answer}
          </div>
        </div>
      )}
    </div>
  );
}
