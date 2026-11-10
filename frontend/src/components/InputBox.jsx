import React, { useState, useRef, useCallback, useEffect } from 'react';

const MIN_ROWS = 1;
const MAX_ROWS = 6;
const LH = 22;
const VP = 16;

// SVG icons
const IconSend = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>
  </svg>
);
const IconSpinner = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--coral)" strokeWidth="2.5" strokeLinecap="round" style={{ animation: 'spin 0.9s linear infinite' }}>
    <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
  </svg>
);

const S = {
  container: { display: 'flex', flexDirection: 'column', gap: '7px' },
  inputRow: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: '10px',
    background: 'var(--bg-input)',
    border: '1px solid var(--border)',
    borderRadius: '12px',
    padding: '8px 8px 8px 14px',
    transition: 'border-color 0.2s, box-shadow 0.2s',
  },
  inputRowFocused: {
    borderColor: 'var(--coral)',
    boxShadow: '0 0 0 3px rgba(255,107,91,0.12)',
  },
  textarea: {
    flex: 1,
    background: 'transparent',
    border: 'none',
    outline: 'none',
    resize: 'none',
    color: 'var(--cream)',
    fontFamily: 'inherit',
    fontSize: '14.5px',
    lineHeight: `${LH}px`,
    padding: '4px 0',
    minHeight: `${LH * MIN_ROWS + VP / 2}px`,
    maxHeight: `${LH * MAX_ROWS + VP / 2}px`,
    overflowY: 'auto',
    caretColor: 'var(--coral)',
  },
  sendBtn: {
    flexShrink: 0,
    width: '38px',
    height: '38px',
    borderRadius: '8px',
    border: 'none',
    background: 'var(--coral)',
    color: '#fff',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'opacity 0.15s, background 0.15s, transform 0.1s',
    fontFamily: 'inherit',
  },
  sendBtnDisabled: { background: 'var(--border)', cursor: 'not-allowed', color: 'var(--cream-muted)' },
  hint: { fontSize: '11px', color: 'var(--cream-muted)', textAlign: 'right', paddingRight: '2px', userSelect: 'none' },
};

export default function InputBox({ onSend, isLoading }) {
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const textareaRef = useRef(null);

  const adjustHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, LH * MAX_ROWS + VP / 2)}px`;
  }, []);

  useEffect(() => { adjustHeight(); }, [value, adjustHeight]);

  const handleSend = useCallback(() => {
    const trimmed = value.trim();
    if (!trimmed || isLoading) return;
    onSend(trimmed);
    setValue('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
  }, [value, isLoading, onSend]);

  const handleKeyDown = useCallback((e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  }, [handleSend]);

  const canSend = value.trim().length > 0 && !isLoading;

  return (
    <div style={S.container}>
      <div style={{ ...S.inputRow, ...(focused ? S.inputRowFocused : {}) }}>
        <textarea
          ref={textareaRef}
          style={S.textarea}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="Ketik pesan atau tempel error... (Enter kirim · Shift+Enter baris baru)"
          disabled={isLoading}
          rows={MIN_ROWS}
          aria-label="Message input"
        />
        <button
          style={{ ...S.sendBtn, ...(canSend ? {} : S.sendBtnDisabled) }}
          onClick={handleSend}
          disabled={!canSend}
          title={isLoading ? 'Menunggu respons…' : 'Kirim (Enter)'}
          onMouseEnter={(e) => { if (canSend) e.currentTarget.style.opacity = '0.85'; }}
          onMouseLeave={(e) => { e.currentTarget.style.opacity = '1'; }}
          onMouseDown={(e) => { if (canSend) e.currentTarget.style.transform = 'scale(0.93)'; }}
          onMouseUp={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
          aria-label="Kirim pesan"
        >
          {isLoading ? <IconSpinner /> : <IconSend />}
        </button>
      </div>
      <div style={S.hint}>
        {isLoading ? 'Agent sedang memproses…' : 'Enter kirim · Shift+Enter baris baru'}
      </div>
    </div>
  );
}
