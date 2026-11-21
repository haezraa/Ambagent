import React, { useState } from 'react';

/**
 * Diff lines for one file, without any card chrome: the timeline node above it
 * already shows the path, the +N/−M summary and the `Pulihkan` button.
 *
 * `diff` shape: { filePath, fileName, addedLines, removedLines,
 *                 diffLines: [{ type: 'add' | 'remove' | 'context', content }], truncated }
 */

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

const S = {
  body: { position: 'relative', maxHeight: '340px', overflow: 'auto', background: '#1b1b1e', border: '1px solid var(--border)', borderRadius: '8px', marginTop: '6px' },
  copyBtn: {
    position: 'sticky', float: 'right', top: '6px', marginRight: '6px',
    display: 'flex', alignItems: 'center', gap: '4px',
    background: 'rgba(255,255,255,0.08)', border: '1px solid var(--border)', borderRadius: '6px',
    color: 'var(--text-muted)', fontFamily: 'inherit', fontSize: '10.5px', padding: '3px 7px', cursor: 'pointer',
  },
  lines: { padding: '6px 0', fontFamily: 'var(--font-mono)', fontSize: 'var(--code-font-size, 12.5px)', lineHeight: 1.6 },
  line: { display: 'flex', gap: '6px', padding: '0 10px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
  lineAdd: { background: 'rgba(34,197,94,0.14)', borderLeft: '2px solid #22c55e' },
  lineRemove: { background: 'rgba(239,68,68,0.14)', borderLeft: '2px solid #ef4444' },
  sign: { color: 'var(--text-muted)', flexShrink: 0, userSelect: 'none' },
  code: { color: 'var(--text-primary)' },
  footer: { padding: '5px 10px', fontSize: '10.5px', color: 'var(--text-muted)', borderTop: '1px solid var(--border)' },
};

export default function DiffBody({ diff }) {
  const [copied, setCopied] = useState(false);
  if (!diff || !Array.isArray(diff.diffLines) || diff.diffLines.length === 0) return null;

  const lines = diff.diffLines;

  const copy = async () => {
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
    <div style={S.body}>
      <button type="button" style={S.copyBtn} onClick={copy} title="Salin diff">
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
  );
}
