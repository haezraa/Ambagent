import React, { useState } from 'react';

/**
 * Collapsible file-diff card (+N −M) shown above an assistant answer.
 * `diff` comes from the tool result: { filePath, fileName, addedLines,
 * removedLines, diffLines: [{ type, content }], truncated }.
 */

const IconCode = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>
  </svg>
);
const IconChevron = ({ open }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
       style={{ transform: open ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.15s' }}>
    <polyline points="6 9 12 15 18 9"/>
  </svg>
);
const IconCopy = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
  </svg>
);
const IconCheck = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12"/>
  </svg>
);

const IconUndo = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>
  </svg>
);

const S = {
  card: {
    background: '#1b1b1e',
    border: '1px solid var(--border)',
    borderRadius: '10px',
    overflow: 'hidden',
    marginBottom: '14px',
    maxWidth: '100%',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    width: '100%',
    padding: '9px 11px',
    background: 'rgba(255,255,255,0.03)',
    border: 'none',
    color: 'var(--text-primary)',
    fontFamily: 'inherit',
    cursor: 'pointer',
    textAlign: 'left',
  },
  codeIcon: { display: 'flex', color: 'var(--text-muted)', flexShrink: 0 },
  fileName: {
    fontFamily: 'var(--font-mono)',
    fontSize: '12px',
    color: 'var(--text-primary)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  statAdded: { fontFamily: 'var(--font-mono)', fontSize: '11.5px', color: '#22c55e', flexShrink: 0 },
  statRemoved: { fontFamily: 'var(--font-mono)', fontSize: '11.5px', color: '#ef4444', flexShrink: 0 },
  chevron: { marginLeft: 'auto', display: 'flex', color: 'var(--text-muted)', flexShrink: 0 },
  headerRight: { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 },
  body: { position: 'relative', maxHeight: '360px', overflow: 'auto', borderTop: '1px solid var(--border)' },
  copyBtn: {
    position: 'sticky',
    float: 'right',
    top: '6px',
    marginRight: '6px',
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    background: 'rgba(255,255,255,0.08)',
    border: '1px solid var(--border)',
    borderRadius: '6px',
    color: 'var(--text-muted)',
    fontFamily: 'inherit',
    fontSize: '10.5px',
    padding: '3px 7px',
    cursor: 'pointer',
  },
  lines: { padding: '6px 0', fontFamily: 'var(--font-mono)', fontSize: '11.5px', lineHeight: 1.6 },
  line: { display: 'flex', gap: '8px', padding: '0 10px', borderLeft: '2px solid transparent', whiteSpace: 'pre-wrap', wordBreak: 'break-all' },
  lineAdd: { background: 'rgba(34, 197, 94, 0.14)', borderLeft: '2px solid #22c55e' },
  lineRemove: { background: 'rgba(239, 68, 68, 0.14)', borderLeft: '2px solid #ef4444' },
  sign: { flexShrink: 0, width: '8px', color: 'var(--text-muted)', userSelect: 'none' },
  code: { flex: 1, color: 'var(--text-primary)' },
  footer: { padding: '6px 11px', fontSize: '10.5px', color: 'var(--text-muted)', borderTop: '1px solid var(--border)' },
  restoreBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '5px',
    background: '#222225',
    border: '1px solid rgba(255,255,255,0.1)',
    borderRadius: '6px',
    padding: '2px 7px',
    color: '#f4f4f5',
    fontSize: '11px',
    fontFamily: 'inherit',
    lineHeight: 1.5,
    cursor: 'pointer',
    flexShrink: 0,
    transition: 'background 0.15s, border-color 0.15s',
  },
  restoreDone: { color: '#3fb950', borderColor: 'rgba(63,185,80,0.3)', background: 'rgba(63,185,80,0.08)', cursor: 'default' },
  restoreError: { color: '#ef4444', borderColor: 'rgba(239,68,68,0.3)', background: 'rgba(239,68,68,0.08)', cursor: 'default' },
};

export default function InlineDiffCard({ diff }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [restoreState, setRestoreState] = useState('idle'); // idle | loading | done | error
  const snapshotId = diff?.snapshotId;

  /** POST the snapshot id; the server rewrites (or removes) the file. */
  const restore = async (e) => {
    e.stopPropagation();
    if (!snapshotId || restoreState === 'loading' || restoreState === 'done') return;

    setRestoreState('loading');
    try {
      const res = await fetch('/api/fs/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snapshotId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || 'Gagal memulihkan file.');
      setRestoreState('done');
    } catch (err) {
      console.error('[InlineDiffCard] restore failed:', err.message);
      setRestoreState('error');
      setTimeout(() => setRestoreState('idle'), 3000);
    }
  };

  if (!diff || !Array.isArray(diff.diffLines) || diff.diffLines.length === 0) return null;

  const lines = diff.diffLines;

  const copy = async (e) => {
    e.stopPropagation();
    const text = lines
      .map((l) => `${l.type === 'add' ? '+' : l.type === 'remove' ? '-' : ' '}${l.content}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked: nothing else to do */ }
  };

  return (
    <div style={S.card}>
      <div
        style={S.header}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((v) => !v); }
        }}
      >
        <span style={S.codeIcon}><IconCode /></span>
        <span style={S.fileName} title={diff.filePath || diff.fileName}>
          {diff.filePath || diff.fileName}
        </span>
        <span style={S.statAdded}>+{diff.addedLines ?? 0}</span>
        <span style={S.statRemoved}>−{diff.removedLines ?? 0}</span>
        <span style={S.headerRight}>
          {snapshotId && (
            <button
              type="button"
              onClick={restore}
              disabled={restoreState === 'loading' || restoreState === 'done'}
              title="Pulihkan file ke kondisi sebelum perubahan"
              style={{
                ...S.restoreBtn,
                ...(restoreState === 'done' ? S.restoreDone : {}),
                ...(restoreState === 'error' ? S.restoreError : {}),
              }}
            >
              {restoreState === 'done' ? <IconCheck /> : <IconUndo />}
              {restoreState === 'loading' ? 'Memulihkan…'
                : restoreState === 'done' ? 'Dipulihkan ✓'
                : restoreState === 'error' ? 'Gagal'
                : 'Pulihkan'}
            </button>
          )}
          <span style={{ ...S.chevron, marginLeft: 0 }}><IconChevron open={open} /></span>
        </span>
      </div>

      {open && (
        <div style={S.body}>
          <button style={S.copyBtn} onClick={copy} title="Salin diff">
            {copied ? <IconCheck /> : <IconCopy />}
            {copied ? 'Tersalin' : 'Salin'}
          </button>
          <div style={S.lines}>
            {lines.map((line, i) => {
              const type = line.type === 'add' ? S.lineAdd : line.type === 'remove' ? S.lineRemove : null;
              return (
                <div key={i} style={{ ...S.line, ...(type || {}) }}>
                  <span style={S.sign}>{line.type === 'add' ? '+' : line.type === 'remove' ? '−' : ' '}</span>
                  <span style={S.code}>{line.content || ' '}</span>
                </div>
              );
            })}
          </div>
          {diff.truncated && <div style={S.footer}>Diff dipotong agar tetap ringan.</div>}
        </div>
      )}
    </div>
  );
}