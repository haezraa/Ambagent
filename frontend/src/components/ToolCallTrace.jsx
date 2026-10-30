import React, { useState, memo } from 'react';

// ── Styles ─────────────────────────────────────────────────────────────────

const styles = {
  container: {
    marginBottom: '8px',
    width: '100%',
    maxWidth: '82%',
  },
  toggleButton: {
    background: 'none',
    border: '1px solid var(--border)',
    borderRadius: '6px',
    padding: '4px 10px',
    fontSize: '12px',
    color: 'var(--text-muted)',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: '5px',
    transition: 'border-color 0.2s, color 0.2s',
    fontFamily: 'inherit',
    marginBottom: '6px',
  },
  stepsContainer: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    padding: '6px 0',
  },
  stepCard: {
    background: 'rgba(13, 17, 23, 0.6)',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    padding: '8px 12px',
    fontSize: '12.5px',
    lineHeight: 1.5,
  },
  stepHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    marginBottom: '2px',
    fontWeight: 600,
  },
  // Thinking step
  thinkingHeader: { color: '#8b949e' },
  thinkingBody: { color: '#8b949e', fontStyle: 'italic' },
  // Tool call step
  toolCallHeader: { color: '#d2a8ff' },
  toolCallName: {
    background: 'rgba(130, 80, 255, 0.12)',
    border: '1px solid rgba(130, 80, 255, 0.25)',
    borderRadius: '4px',
    padding: '0 5px',
    fontFamily: 'monospace',
    fontSize: '11.5px',
  },
  toolCallArgs: {
    background: 'rgba(22, 27, 34, 0.8)',
    border: '1px solid var(--border)',
    borderRadius: '6px',
    padding: '6px 8px',
    marginTop: '4px',
    fontFamily: '"Fira Code", "Cascadia Code", Consolas, monospace',
    fontSize: '11px',
    color: '#79c0ff',
    overflowX: 'auto',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
    maxHeight: '180px',
    overflowY: 'auto',
  },
  // Tool result step
  toolResultSuccess: { color: 'var(--accent-green)' },
  toolResultError: { color: 'var(--accent-red)' },
  toolResultBody: {
    color: '#8b949e',
    fontFamily: '"Fira Code", "Cascadia Code", Consolas, monospace',
    fontSize: '11px',
    marginTop: '4px',
    wordBreak: 'break-all',
    whiteSpace: 'pre-wrap',
  },
};

// ── Step renderers ─────────────────────────────────────────────────────────

/**
 * Renders a `thinking` trace step.
 * @param {{ content: string }} step
 */
function ThinkingStep({ step }) {
  return (
    <div style={styles.stepCard}>
      <div style={{ ...styles.stepHeader, ...styles.thinkingHeader }}>
        <span>💭</span>
        <span>Thinking</span>
      </div>
      <div style={styles.thinkingBody}>{step.content}</div>
    </div>
  );
}

/**
 * Renders a `tool_call` trace step.
 * @param {{ tool: string, args: object }} step
 */
function ToolCallStep({ step }) {
  const argsStr = step.args
    ? JSON.stringify(step.args, null, 2)
    : '{}';

  return (
    <div style={styles.stepCard}>
      <div style={{ ...styles.stepHeader, ...styles.toolCallHeader }}>
        <span>🔧</span>
        <span>Tool Call:</span>
        <span style={styles.toolCallName}>{step.tool}</span>
      </div>
      <pre style={styles.toolCallArgs}>{argsStr}</pre>
    </div>
  );
}

/**
 * Renders a `tool_result` trace step.
 * Truncates the result text to 200 characters.
 * @param {{ tool: string, result: any, error?: string }} step
 */
function ToolResultStep({ step }) {
  const hasError = Boolean(step.error);
  const headerStyle = hasError ? styles.toolResultError : styles.toolResultSuccess;
  const icon = hasError ? '❌' : '✅';
  const label = hasError ? 'Error' : 'Result';

  // Stringify the result / error for display
  let resultStr = '';
  if (hasError) {
    resultStr = String(step.error);
  } else if (step.result === null || step.result === undefined) {
    resultStr = '(empty)';
  } else if (typeof step.result === 'string') {
    resultStr = step.result;
  } else {
    try {
      resultStr = JSON.stringify(step.result, null, 2);
    } catch {
      resultStr = String(step.result);
    }
  }

  // Truncate to 200 chars
  const truncated = resultStr.length > 200 ? resultStr.slice(0, 200) + '…' : resultStr;

  return (
    <div style={styles.stepCard}>
      <div style={{ ...styles.stepHeader, ...headerStyle }}>
        <span>{icon}</span>
        <span>{label}:</span>
        <span style={{ ...styles.toolCallName, ...headerStyle }}>{step.tool}</span>
      </div>
      <div style={styles.toolResultBody}>{truncated}</div>
    </div>
  );
}

// ── Main Component ─────────────────────────────────────────────────────────

/**
 * ToolCallTrace — Collapsible section showing the agent's reasoning steps.
 *
 * @param {{ steps: Array<{
 *   type: 'thinking'|'tool_call'|'tool_result',
 *   [key: string]: any
 * }> }} props
 */
function ToolCallTrace({ steps }) {
  const [expanded, setExpanded] = useState(false);

  if (!steps || steps.length === 0) return null;

  return (
    <div style={styles.container}>
      {/* Toggle button */}
      <button
        style={styles.toggleButton}
        onClick={() => setExpanded((v) => !v)}
        onMouseEnter={(e) => {
          e.currentTarget.style.borderColor = 'var(--accent-blue)';
          e.currentTarget.style.color = 'var(--accent-blue)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.borderColor = 'var(--border)';
          e.currentTarget.style.color = 'var(--text-muted)';
        }}
        title={expanded ? 'Hide agent reasoning steps' : 'Show agent reasoning steps'}
      >
        <span>🔍</span>
        <span>{expanded ? 'Hide agent steps' : 'Show agent steps'}</span>
        <span style={{ marginLeft: '2px' }}>{expanded ? '▲' : '▼'}</span>
        <span
          style={{
            marginLeft: '4px',
            background: 'var(--bg-input)',
            borderRadius: '10px',
            padding: '0 6px',
            fontSize: '10px',
          }}
        >
          {steps.length}
        </span>
      </button>

      {/* Steps list */}
      {expanded && (
        <div style={styles.stepsContainer}>
          {steps.map((step, idx) => {
            switch (step.type) {
              case 'thinking':
                return <ThinkingStep key={idx} step={step} />;
              case 'tool_call':
                return <ToolCallStep key={idx} step={step} />;
              case 'tool_result':
                return <ToolResultStep key={idx} step={step} />;
              default:
                return (
                  <div key={idx} style={styles.stepCard}>
                    <span style={{ color: 'var(--text-muted)' }}>
                      Unknown step type: {step.type}
                    </span>
                  </div>
                );
            }
          })}
        </div>
      )}
    </div>
  );
}

export default memo(ToolCallTrace);
