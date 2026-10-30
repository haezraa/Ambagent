import React, { memo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';
import ToolCallTrace from './ToolCallTrace.jsx';

// ── Styles ─────────────────────────────────────────────────────────────────

const styles = {
  wrapper: {
    display: 'flex',
    flexDirection: 'column',
    marginBottom: '20px',
  },
  wrapperUser: {
    alignItems: 'flex-end',
  },
  wrapperAssistant: {
    alignItems: 'flex-start',
  },
  roleLabel: {
    fontSize: '11px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
    marginBottom: '5px',
    color: 'var(--text-muted)',
  },
  roleLabelUser: {
    color: 'var(--accent-blue)',
  },
  bubble: {
    maxWidth: '82%',
    borderRadius: '14px',
    padding: '12px 16px',
    lineHeight: 1.65,
    wordBreak: 'break-word',
    position: 'relative',
  },
  bubbleUser: {
    background: 'linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%)',
    color: '#fff',
    borderBottomRightRadius: '4px',
    fontSize: '14.5px',
    whiteSpace: 'pre-wrap',
  },
  bubbleAssistant: {
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    color: 'var(--text-primary)',
    borderBottomLeftRadius: '4px',
    fontSize: '14.5px',
    width: '100%',
    maxWidth: '100%',
  },
  bubbleError: {
    background: 'rgba(248, 81, 73, 0.10)',
    border: '1px solid var(--accent-red)',
    color: 'var(--accent-red)',
  },
};

// ── Markdown code block renderer ───────────────────────────────────────────

/**
 * Custom renderer for fenced code blocks inside Markdown.
 * Uses react-syntax-highlighter with the oneDark Prism theme.
 */
function CodeBlock({ node, inline, className, children, ...props }) {
  const match = /language-(\w+)/.exec(className || '');
  const language = match ? match[1] : 'text';
  const codeString = String(children).replace(/\n$/, '');

  if (inline) {
    return (
      <code className={className} {...props}>
        {children}
      </code>
    );
  }

  return (
    <SyntaxHighlighter
      style={oneDark}
      language={language}
      PreTag="div"
      customStyle={{
        margin: 0,
        borderRadius: '8px',
        fontSize: '13px',
        lineHeight: '1.55',
      }}
      showLineNumbers={codeString.split('\n').length > 4}
      wrapLongLines
      {...props}
    >
      {codeString}
    </SyntaxHighlighter>
  );
}

// ── Component ──────────────────────────────────────────────────────────────

/**
 * MessageBubble — Renders a single chat message.
 *
 * @param {{ message: {
 *   id: string,
 *   role: 'user'|'assistant',
 *   content: string,
 *   status: 'complete'|'streaming'|'error',
 *   toolTrace: Array
 * }}} props
 */
function MessageBubble({ message }) {
  const { role, content, status, toolTrace } = message;
  const isUser = role === 'user';
  const isError = status === 'error';
  const isStreaming = status === 'streaming';

  // Determine dynamic styles
  const wrapperStyle = {
    ...styles.wrapper,
    ...(isUser ? styles.wrapperUser : styles.wrapperAssistant),
  };

  const bubbleStyle = {
    ...styles.bubble,
    ...(isUser ? styles.bubbleUser : styles.bubbleAssistant),
    ...(isError ? styles.bubbleError : {}),
  };

  const roleLabelStyle = {
    ...styles.roleLabel,
    ...(isUser ? styles.roleLabelUser : {}),
  };

  return (
    <div style={wrapperStyle} className="message-appear">
      {/* Role label */}
      <span style={roleLabelStyle}>{isUser ? 'You' : '🤖 Agent'}</span>

      {/* Tool call trace (only for assistant messages with trace data) */}
      {!isUser && toolTrace && toolTrace.length > 0 && (
        <ToolCallTrace steps={toolTrace} />
      )}

      {/* Message bubble */}
      <div style={bubbleStyle}>
        {isUser ? (
          // User messages are plain text (preserve whitespace/newlines)
          <span>{content}</span>
        ) : (
          // Assistant messages are rendered as Markdown
          <div className="markdown-body">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                code: CodeBlock,
              }}
            >
              {content || ' '}
            </ReactMarkdown>

            {/* Blinking cursor during streaming */}
            {isStreaming && <span className="blinking-cursor">▌</span>}
          </div>
        )}
      </div>
    </div>
  );
}

export default memo(MessageBubble);
