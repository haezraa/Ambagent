import React, { memo } from 'react';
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
  const { role, content, status, toolTrace } = message;
  const isUser = role === 'user';
  const isError = status === 'error';
  const isStreaming = status === 'streaming';

  return (
    <div style={{ ...S.wrapper, ...(isUser ? S.wrapperUser : S.wrapperAssistant) }} className="message-appear">
      <span style={{ ...S.label, ...(isUser ? S.labelUser : {}) }}>{isUser ? 'Kamu' : 'Ambagent'}</span>

      {!isUser && toolTrace && toolTrace.length > 0 && <ToolCallTrace steps={toolTrace} />}

      <div style={{ ...S.bubble, ...(isUser ? S.bubbleUser : S.bubbleAssistant), ...(isError ? S.bubbleError : {}) }}>
        {isUser ? (
          <span>{content}</span>
        ) : (
          <div className="markdown-body">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ code: CodeBlock }}>
              {content || ' '}
            </ReactMarkdown>
            {isStreaming && <span className="blinking-cursor">▌</span>}
          </div>
        )}
      </div>
    </div>
  );
}

export default memo(MessageBubble);
