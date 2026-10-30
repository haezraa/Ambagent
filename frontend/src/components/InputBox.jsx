import React, { useState, useRef, useCallback, useEffect } from 'react';

// ── Constants ──────────────────────────────────────────────────────────────

const MIN_ROWS = 1;
const MAX_ROWS = 6;
const LINE_HEIGHT_PX = 22; // Approximate line height for the textarea font
const VERTICAL_PADDING_PX = 16; // Top + bottom padding (8px each)

const PLACEHOLDER = 'Paste error message here... (Enter to send, Shift+Enter for newline)';

// ── Styles ─────────────────────────────────────────────────────────────────

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  inputRow: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: '10px',
    background: 'var(--bg-input)',
    border: '1px solid var(--border)',
    borderRadius: '12px',
    padding: '8px 8px 8px 14px',
    transition: 'border-color 0.2s',
  },
  inputRowFocused: {
    borderColor: 'var(--accent-blue)',
    boxShadow: '0 0 0 3px rgba(88, 166, 255, 0.12)',
  },
  textarea: {
    flex: 1,
    background: 'transparent',
    border: 'none',
    outline: 'none',
    resize: 'none',
    color: 'var(--text-primary)',
    fontFamily: 'inherit',
    fontSize: '14.5px',
    lineHeight: `${LINE_HEIGHT_PX}px`,
    padding: '4px 0',
    minHeight: `${LINE_HEIGHT_PX * MIN_ROWS + VERTICAL_PADDING_PX / 2}px`,
    maxHeight: `${LINE_HEIGHT_PX * MAX_ROWS + VERTICAL_PADDING_PX / 2}px`,
    overflowY: 'auto',
    caretColor: 'var(--accent-blue)',
  },
  sendButton: {
    flexShrink: 0,
    width: '38px',
    height: '38px',
    borderRadius: '8px',
    border: 'none',
    background: 'var(--accent-blue)',
    color: '#0d1117',
    fontSize: '18px',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'opacity 0.2s, background 0.2s, transform 0.1s',
    fontFamily: 'inherit',
  },
  sendButtonDisabled: {
    background: 'var(--border)',
    cursor: 'not-allowed',
    color: 'var(--text-muted)',
  },
  hintText: {
    fontSize: '11px',
    color: 'var(--text-muted)',
    textAlign: 'right',
    paddingRight: '2px',
    userSelect: 'none',
  },
};

// ── Component ──────────────────────────────────────────────────────────────

/**
 * InputBox — Auto-resizing textarea with send button.
 *
 * @param {{
 *   onSend: (text: string) => void,
 *   isLoading: boolean
 * }} props
 */
export default function InputBox({ onSend, isLoading }) {
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const textareaRef = useRef(null);

  /** Auto-resize the textarea based on content */
  const adjustHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    // Reset height so scrollHeight reflects actual content
    el.style.height = 'auto';
    const newHeight = Math.min(
      el.scrollHeight,
      LINE_HEIGHT_PX * MAX_ROWS + VERTICAL_PADDING_PX / 2
    );
    el.style.height = `${newHeight}px`;
  }, []);

  useEffect(() => {
    adjustHeight();
  }, [value, adjustHeight]);

  /** Submit the current value */
  const handleSend = useCallback(() => {
    const trimmed = value.trim();
    if (!trimmed || isLoading) return;
    onSend(trimmed);
    setValue('');
    // Reset height after clear
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  }, [value, isLoading, onSend]);

  /** Keyboard handler: Enter = send, Shift+Enter = newline */
  const handleKeyDown = useCallback(
    (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend]
  );

  const handleChange = (e) => {
    setValue(e.target.value);
  };

  const canSend = value.trim().length > 0 && !isLoading;

  const inputRowStyle = {
    ...styles.inputRow,
    ...(focused ? styles.inputRowFocused : {}),
  };

  const sendButtonStyle = {
    ...styles.sendButton,
    ...(canSend ? {} : styles.sendButtonDisabled),
  };

  return (
    <div style={styles.container}>
      <div style={inputRowStyle}>
        {/* ── Textarea ──────────────────────────────────────────────────── */}
        <textarea
          ref={textareaRef}
          style={styles.textarea}
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={PLACEHOLDER}
          disabled={isLoading}
          rows={MIN_ROWS}
          aria-label="Message input"
          aria-multiline="true"
        />

        {/* ── Send Button ───────────────────────────────────────────────── */}
        <button
          style={sendButtonStyle}
          onClick={handleSend}
          disabled={!canSend}
          title={isLoading ? 'Waiting for response…' : 'Send message (Enter)'}
          onMouseEnter={(e) => {
            if (canSend) e.currentTarget.style.opacity = '0.85';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.opacity = '1';
          }}
          onMouseDown={(e) => {
            if (canSend) e.currentTarget.style.transform = 'scale(0.94)';
          }}
          onMouseUp={(e) => {
            e.currentTarget.style.transform = 'scale(1)';
          }}
          aria-label="Send message"
        >
          {isLoading ? (
            // Subtle spinner while loading
            <span style={{ fontSize: '14px', animation: 'spin 1s linear infinite' }}>⏳</span>
          ) : (
            '✈️'
          )}
        </button>
      </div>

      {/* ── Hint text ─────────────────────────────────────────────────────── */}
      <div style={styles.hintText}>
        {isLoading
          ? '⏳ Agent is thinking…'
          : 'Enter to send · Shift+Enter for newline'}
      </div>
    </div>
  );
}
