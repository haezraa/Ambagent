import React, { memo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import AgentTimeline from './AgentTimeline.jsx';

const S = {
  wrapper: { display: 'flex', flexDirection: 'column', marginBottom: '22px', minWidth: 0 },
  wrapperUser: { alignItems: 'flex-end' },
  wrapperAssistant: { alignItems: 'stretch' },
  bubble: { borderRadius: '14px', padding: '11px 16px', lineHeight: 1.65, wordBreak: 'break-word', position: 'relative' },
  imageRow: { display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' },
  image: {
    maxWidth: '220px', maxHeight: '180px', borderRadius: '9px', display: 'block',
    border: '1px solid rgba(0,0,0,0.35)', cursor: 'zoom-in', objectFit: 'cover',
    background: 'rgba(0,0,0,0.25)',
  },
  lightbox: {
    position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(0,0,0,0.86)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '28px',
    cursor: 'zoom-out', animation: 'backdropFadeIn 0.15s ease-out',
  },
  lightboxImg: {
    maxWidth: '94vw', maxHeight: '92vh', borderRadius: '10px',
    boxShadow: '0 24px 80px rgba(0,0,0,0.75)', objectFit: 'contain',
  },
  // Only user messages get a bubble.
  bubbleUser: {
    maxWidth: '82%',
    background: 'var(--bg-elevated)',
    color: 'var(--text-primary)',
    border: '1px solid var(--border)',
    borderBottomRightRadius: '4px',
    fontSize: '14.5px',
    whiteSpace: 'pre-wrap',
  },
  // Assistant answers sit directly on the app background (ChatGPT / DeepSeek style).
  assistantBody: { fontSize: '14.5px', color: 'var(--text-primary)', minWidth: 0 },
  errorText: { color: 'var(--danger)', fontSize: '14px', whiteSpace: 'pre-wrap' },
};

// react-markdown v9 removed the `inline` prop, so the element shape decides:
// a bare `<code>` is inline, `<pre><code>` is a fenced block.
const textOf = (node) => {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return node.props ? textOf(node.props.children) : '';
};

const InlineCode = ({ children, node, ...props }) => (
  <code className="md-code-inline" {...props}>{children}</code>
);

const FencedCode = ({ children, node, ...props }) => {
  const child = Array.isArray(children) ? children[0] : children;
  const match = /language-(\w+)/.exec(child?.props?.className || '');

  return (
    <SyntaxHighlighter
      style={vscDarkPlus}
      language={match ? match[1] : 'text'}
      PreTag="div"
      customStyle={{ margin: '0.7em 0', borderRadius: '8px', fontSize: 'var(--code-font-size, 12.5px)', overflowX: 'auto' }}
      {...props}
    >
      {textOf(children).replace(/\n$/, '')}
    </SyntaxHighlighter>
  );
};

// Ghost action row under a bubble. Visibility lives in CSS (`.msg-actions`) —
// an inline `opacity` here would beat the stylesheet and hide the row forever.
const A = {
  row: { display: 'flex', gap: '6px', margin: '7px 2px 0' },
  // Icon-only ghost button: no box, lights up on hover.
  iconBtn: {
    width: '26px',
    height: '26px',
    padding: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    border: 'none',
    background: 'transparent',
    borderRadius: '6px',
    color: '#71717a',
    cursor: 'pointer',
    transition: 'background 0.15s, color 0.15s',
  },
  // Text button, only used inside the inline editor.
  btn: {
    background: 'transparent',
    border: '1px solid var(--border)',
    borderRadius: '6px',
    color: 'var(--text-muted)',
    fontFamily: 'inherit',
    fontSize: '11.5px',
    lineHeight: 1.4,
    padding: '3px 9px',
    cursor: 'pointer',
    transition: 'color 0.15s, border-color 0.15s',
  },
  editWrap: { display: 'flex', flexDirection: 'column', gap: '7px', minWidth: '280px' },
  editArea: {
    width: '100%',
    minHeight: '78px',
    boxSizing: 'border-box',
    resize: 'vertical',
    background: 'var(--bg-primary)',
    color: 'var(--text-primary)',
    fontFamily: 'inherit',
    fontSize: '14.5px',
    lineHeight: 1.6,
    padding: '8px 10px',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    outline: 'none',
  },
  editHint: { fontSize: '11px', color: 'var(--text-muted)', textAlign: 'right' },
};

// Minimal line icons (Feather geometry), sized for the 26px ghost buttons.
const ICON = {
  width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none',
  stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round',
  'aria-hidden': true, focusable: 'false',
};
const IconPencil = () => (
  <svg {...ICON}><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" /></svg>
);
const IconCopy = () => (
  <svg {...ICON}>
    <rect x="9" y="9" width="13" height="13" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);
const IconCheck = () => (
  <svg {...ICON}><polyline points="20 6 9 17 4 12" /></svg>
);
const IconRetry = () => (
  <svg {...ICON}>
    <polyline points="23 4 23 10 17 10" />
    <polyline points="1 20 1 14 7 14" />
    <path d="M3.5 9a9 9 0 0 1 14.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15" />
  </svg>
);

function MessageBubble({ message, disabled = false, onEdit, onRetry, onOpenFile = null, onRestored = null, uiPrefs = null }) {
  const { role, content, status, toolTrace, images, diffs, createdAt } = message;
  const [lightbox, setLightbox] = useState(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const isUser = role === 'user';
  const isError = status === 'error';
  const isStreaming = status === 'streaming';
  const hasImages = Array.isArray(images) && images.length > 0;
  const hasText = String(content ?? '').trim().length > 0;
  const hasTrace = Array.isArray(toolTrace) && toolTrace.length > 0;
  const hasDiffs = Array.isArray(diffs) && diffs.length > 0;

  const copy = () => {
    navigator.clipboard?.writeText(String(content ?? '')).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      (err) => console.warn('[MessageBubble] copy failed:', err.message)
    );
  };

  const submitEdit = () => {
    const next = draft.trim();
    if (!next || disabled) return;
    setEditing(false);
    if (onEdit) onEdit(message.id, next);
  };

  const editKeys = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submitEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditing(false);
    }
  };

  const actions = (
    <div
      className={`msg-actions${isUser ? ' msg-actions-end' : ''}${isError ? ' msg-actions-pinned' : ''}`}
      style={A.row}
    >
      {isUser ? (
        <button type="button" style={A.iconBtn} title="Edit" aria-label="Edit" disabled={disabled}
          onClick={() => { setDraft(content || ''); setEditing(true); }}>
          <IconPencil />
        </button>
      ) : (
        <button type="button" style={A.iconBtn} title="Coba lagi" aria-label="Coba lagi" disabled={disabled || isStreaming}
          onClick={() => onRetry && onRetry(message.id)}>
          <IconRetry />
        </button>
      )}
      <button type="button" style={A.iconBtn} title="Salin" aria-label="Salin" onClick={copy}>
        {copied ? <IconCheck /> : <IconCopy />}
      </button>
    </div>
  );

  // The assistant answer body: a timeline node when steps exist above it, a
  // plain block otherwise.
  const answerBody = (
    <div style={S.assistantBody}>
      {isError ? (
        <div style={S.errorText}>{content}</div>
      ) : (
        <div className="markdown-body">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ code: InlineCode, pre: FencedCode }}>
            {content || ' '}
          </ReactMarkdown>
          {isStreaming && <span className="blinking-cursor">▌</span>}
        </div>
      )}
    </div>
  );

  // An assistant turn with no text yet is not a bubble: show only its tool
  // timeline while streaming, and nothing at all otherwise.
  if (!isUser && !hasText) {
    if (!hasTrace && !hasDiffs) return null;
    return (
      <div style={{ ...S.wrapper, ...S.wrapperAssistant }} className="message-appear msg-wrap">
        <AgentTimeline steps={toolTrace} diffs={diffs} createdAt={createdAt} streaming={isStreaming} onOpenFile={onOpenFile} onRestored={onRestored} uiPrefs={uiPrefs} />
        {actions}
      </div>
    );
  }

  return (
    <div
      style={{ ...S.wrapper, ...(isUser ? S.wrapperUser : S.wrapperAssistant) }}
      className="message-appear msg-wrap"
    >
      {isUser ? (
        <div style={{ ...S.bubble, ...S.bubbleUser }}>
          {hasImages && (
            <div style={S.imageRow}>
              {images.map((img) => (
                <img
                  key={img.url}
                  src={img.url}
                  alt={img.filename || 'lampiran'}
                  style={S.image}
                  onClick={() => setLightbox(img)}
                  title="Klik untuk memperbesar"
                />
              ))}
            </div>
          )}
          {editing ? (
            <div style={A.editWrap}>
              <textarea
                autoFocus
                aria-label="Edit pesan"
                style={A.editArea}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={editKeys}
              />
              <div style={A.editHint}>Ctrl+Enter kirim · Esc batal</div>
              <div className="msg-actions msg-actions-end msg-actions-pinned" style={A.row}>
                <button type="button" style={A.btn} title="Simpan dan kirim" disabled={disabled} onClick={submitEdit}>
                  Simpan &amp; Kirim
                </button>
                <button type="button" style={A.btn} title="Batal" onClick={() => setEditing(false)}>
                  Batal
                </button>
              </div>
            </div>
          ) : (
            content && <span>{content}</span>
          )}
        </div>
      ) : (
        hasTrace || hasDiffs ? (
          <AgentTimeline
            steps={toolTrace}
            diffs={diffs}
            createdAt={createdAt}
            streaming={isStreaming}
            answer={answerBody}
            onOpenFile={onOpenFile}
            onRestored={onRestored}
            uiPrefs={uiPrefs}
          />
        ) : (
          answerBody
        )
      )}

      {!editing && actions}

      {lightbox && (
        <div style={S.lightbox} onClick={() => setLightbox(null)} role="dialog" aria-modal="true">
          <img src={lightbox.url} alt={lightbox.filename || 'lampiran'} style={S.lightboxImg} />
        </div>
      )}
    </div>
  );
}

export default memo(MessageBubble);