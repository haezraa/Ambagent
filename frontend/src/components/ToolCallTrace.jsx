import React, { useState, memo } from 'react';

const S = {
  container: { marginBottom: '8px', width: '100%', maxWidth: '82%' },
  toggleBtn: {
    background: 'none',
    border: '1px solid var(--border)',
    borderRadius: '6px',
    padding: '4px 10px',
    fontSize: '12px',
    color: 'var(--cream-muted)',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: '5px',
    transition: 'border-color 0.15s, color 0.15s',
    fontFamily: 'inherit',
    marginBottom: '6px',
  },
  steps: { display: 'flex', flexDirection: 'column', gap: '4px', paddingBottom: '4px' },
  card: {
    background: 'rgba(13,11,40,0.7)',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    padding: '8px 12px',
    fontSize: '12.5px',
    lineHeight: 1.5,
  },
  row: { display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '2px', fontWeight: 600 },
  tag: {
    background: 'rgba(255,107,91,0.12)',
    border: '1px solid rgba(255,107,91,0.25)',
    borderRadius: '4px',
    padding: '0 5px',
    fontFamily: 'var(--font-mono)',
    fontSize: '11.5px',
    color: 'var(--coral)',
  },
  pre: {
    background: 'rgba(0,0,0,0.3)',
    border: '1px solid var(--border)',
    borderRadius: '6px',
    padding: '6px 8px',
    marginTop: '4px',
    fontFamily: 'var(--font-mono)',
    fontSize: '11px',
    color: 'var(--cream-muted)',
    overflowX: 'auto',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
    maxHeight: '180px',
    overflowY: 'auto',
  },
  badge: {
    marginLeft: '4px',
    background: 'rgba(244,237,224,0.08)',
    borderRadius: '10px',
    padding: '0 6px',
    fontSize: '10px',
    color: 'var(--cream-muted)',
  },
};

function ThinkingStep({ step }) {
  return (
    <div style={S.card}>
      <div style={{ ...S.row, color: 'var(--cream-muted)' }}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
        <span>Berpikir</span>
      </div>
      <div style={{ color: 'var(--cream-muted)', fontStyle: 'italic' }}>{step.content}</div>
    </div>
  );
}

function ToolCallStep({ step }) {
  return (
    <div style={S.card}>
      <div style={{ ...S.row, color: 'var(--cream)' }}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--coral)" strokeWidth="2" strokeLinecap="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>
        <span>Tool:</span>
        <span style={S.tag}>{step.tool}</span>
      </div>
      <pre style={S.pre}>{JSON.stringify(step.args, null, 2)}</pre>
    </div>
  );
}

function ToolResultStep({ step }) {
  const hasError = Boolean(step.error);
  let str = '';
  if (hasError) str = String(step.error);
  else if (step.result == null) str = '(empty)';
  else if (typeof step.result === 'string') str = step.result;
  else { try { str = JSON.stringify(step.result, null, 2); } catch { str = String(step.result); } }

  const truncated = str.length > 300 ? str.slice(0, 300) + '…' : str;

  return (
    <div style={S.card}>
      <div style={{ ...S.row, color: hasError ? 'var(--coral)' : '#3fb950' }}>
        {hasError
          ? <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
          : <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
        }
        <span>{hasError ? 'Error' : 'Hasil'}:</span>
        <span style={{ ...S.tag, color: hasError ? 'var(--coral)' : '#3fb950', borderColor: hasError ? 'rgba(255,107,91,0.25)' : 'rgba(63,185,80,0.25)', background: hasError ? 'rgba(255,107,91,0.1)' : 'rgba(63,185,80,0.1)' }}>{step.tool}</span>
      </div>
      <div style={{ ...S.pre, color: hasError ? 'var(--coral)' : 'var(--cream-muted)' }}>{truncated}</div>
    </div>
  );
}

function ToolCallTrace({ steps }) {
  const [expanded, setExpanded] = useState(false);
  if (!steps || steps.length === 0) return null;

  return (
    <div style={S.container}>
      <button
        style={S.toggleBtn}
        onClick={() => setExpanded((v) => !v)}
        onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--coral)'; e.currentTarget.style.color = 'var(--cream)'; }}
        onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.color = 'var(--cream-muted)'; }}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <span>{expanded ? 'Sembunyikan' : 'Lihat'} langkah agent</span>
        <span>{expanded ? '▲' : '▼'}</span>
        <span style={S.badge}>{steps.length}</span>
      </button>
      {expanded && (
        <div style={S.steps}>
          {steps.map((step, i) => {
            switch (step.type) {
              case 'thinking':    return <ThinkingStep key={i} step={step} />;
              case 'tool_call':   return <ToolCallStep key={i} step={step} />;
              case 'tool_result': return <ToolResultStep key={i} step={step} />;
              default: return <div key={i} style={{ ...S.card, color: 'var(--cream-muted)' }}>Unknown step: {step.type}</div>;
            }
          })}
        </div>
      )}
    </div>
  );
}

export default memo(ToolCallTrace);
