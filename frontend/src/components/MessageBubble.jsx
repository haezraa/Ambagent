import React, { memo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import ToolCallTrace from './ToolCallTrace.jsx';

const S = {
  wrapper: { display: 'flex', flexDirection: 'column', marginBottom: '20px' },
  wrapperUser: { alignItems: 'flex-end' },
  wrapperAssistant: { alignItems: 'flex-start' },
  label: { fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '5px', color: 'var(--cream-muted)' },
  labelUser: { color: 'var(--coral)' },
  bubble: { maxWidth: '82%', borderRadius: '14px', padding: '11px 16px', lineHeight: 1.65, wordBreak: 'break-word', position: 'relative' },
  imageRow: { display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' },
  image: {
    maxWidth: '220px', maxHeight: '180px', borderRadius: '9px', display: 'block',
    border: '1px solid rgba(20,18,61,0.35)', cursor: 'zoom-in', objectFit: 'cover',
    background: 'rgba(20,18,61,0.25)',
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
  bubbleUser: {
    background: 'linear-gradient(135deg, var(--coral-dark) 0%, var(--coral) 100%)',
    color: '#fff',
    borderBottomRightRadius: '4px',
    fontSize: '14.5px',
    whiteSpace: 'pre-wrap',
  },
  bubbleAssistant: {
    background: 'var(--navy-light)',
    border: '1px solid var(--border)',
    color: 'var(--cream)',
    borderBottomLeftRadius: '4px',
    fontSize: '14.5px',
    width: '100%',
    maxWidth: '100%',
  },
  bubbleError: {
    background: 'rgba(255,107,91,0.1)',
    border: '1px solid var(--coral)',
    color: 'var(--coral)',
  },
};

function CodeBlock({ node, inline, className, children, ...props }) {
  const match = /language-(\w+)/.exec(className || '');
  const language = match ? match[1] : 'text';
  const code = String(children).replace(/\n$/, '');

  if (inline) return <code className={className} {...props}>{children}</code>;

  return (
    <SyntaxHighlighter
      style={vscDarkPlus}
      language={language}
      PreTag="div"
      customStyle={{ margin: 0, borderRadius: '8px', fontSize: '13px', lineHeight: '1.55', background: 'rgba(0,0,0,0.4)' }}
      showLineNumbers={code.split('\n').length > 4}
      wrapLongLines
      {...props}
    >
      {code}
    </SyntaxHighlighter>
  );
}

function MessageBubble({ message }) {
  const { role, content, status, toolTrace, images } = message;
  const [lightbox, setLightbox] = useState(null);
  const isUser = role === 'user';
  const isError = status === 'error';
  const isStreaming = status === 'streaming';
  const hasImages = Array.isArray(images) && images.length > 0;

  return (
    <div style={{ ...S.wrapper, ...(isUser ? S.wrapperUser : S.wrapperAssistant) }} className="message-appear">
      <span style={{ ...S.label, ...(isUser ? S.labelUser : {}) }}>{isUser ? 'Kamu' : 'Ambagent'}</span>

      {!isUser && toolTrace && toolTrace.length > 0 && <ToolCallTrace steps={toolTrace} />}

      <div style={{ ...S.bubble, ...(isUser ? S.bubbleUser : S.bubbleAssistant), ...(isError ? S.bubbleError : {}) }}>
        {isUser ? (
          <>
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
            {content && <span>{content}</span>}
          </>
        ) : (
          <div className="markdown-body">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ code: CodeBlock }}>
              {content || ' '}
            </ReactMarkdown>
            {isStreaming && <span className="blinking-cursor">▌</span>}
          </div>
        )}
      </div>

      {lightbox && (
        <div style={S.lightbox} onClick={() => setLightbox(null)} role="dialog" aria-modal="true">
          <img src={lightbox.url} alt={lightbox.filename || 'lampiran'} style={S.lightboxImg} />
        </div>
      )}
    </div>
  );
}

export default memo(MessageBubble);
