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

const CodeBlock = ({ inline, className, children, ...props }) => {
  const match = /language-(\w+)/.exec(className || '');
  const code = String(children).replace(/\n$/, '');

  if (inline) return <code className={className} {...props}>{children}</code>;

  return (
    <SyntaxHighlighter
      style={vscDarkPlus}
      language={match ? match[1] : 'text'}
      PreTag="div"
      customStyle={{ margin: '0.7em 0', borderRadius: '8px', fontSize: '12.5px' }}
      {...props}
    >
      {code}
    </SyntaxHighlighter>
  );
};

function MessageBubble({ message }) {
  const { role, content, status, toolTrace, images, diffs, createdAt } = message;
  const [lightbox, setLightbox] = useState(null);
  const isUser = role === 'user';
  const isError = status === 'error';
  const isStreaming = status === 'streaming';
  const hasImages = Array.isArray(images) && images.length > 0;
  const hasText = String(content ?? '').trim().length > 0;
  const hasTrace = Array.isArray(toolTrace) && toolTrace.length > 0;
  const hasDiffs = Array.isArray(diffs) && diffs.length > 0;

  // The assistant answer body: a timeline node when steps exist above it, a
  // plain block otherwise.
  const answerBody = (
    <div style={S.assistantBody}>
      {isError ? (
        <div style={S.errorText}>{content}</div>
      ) : (
        <div className="markdown-body">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ code: CodeBlock }}>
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
      <div style={{ ...S.wrapper, ...S.wrapperAssistant }} className="message-appear">
        <AgentTimeline steps={toolTrace} diffs={diffs} createdAt={createdAt} streaming={isStreaming} />
      </div>
    );
  }

  return (
    <div style={{ ...S.wrapper, ...(isUser ? S.wrapperUser : S.wrapperAssistant) }} className="message-appear">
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
          {content && <span>{content}</span>}
        </div>
      ) : (
        hasTrace || hasDiffs ? (
          <AgentTimeline
            steps={toolTrace}
            diffs={diffs}
            createdAt={createdAt}
            streaming={isStreaming}
            answer={answerBody}
          />
        ) : (
          answerBody
        )
      )}

      {lightbox && (
        <div style={S.lightbox} onClick={() => setLightbox(null)} role="dialog" aria-modal="true">
          <img src={lightbox.url} alt={lightbox.filename || 'lampiran'} style={S.lightboxImg} />
        </div>
      )}
    </div>
  );
}

export default memo(MessageBubble);