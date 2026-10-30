import React, { useEffect, useRef } from 'react';
import { useChat } from '../hooks/useChat.js';
import MessageBubble from './MessageBubble.jsx';
import ApprovalDialog from './ApprovalDialog.jsx';
import InputBox from './InputBox.jsx';

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    maxWidth: '900px',
    margin: '0 auto',
    width: '100%',
  },
  messagesArea: {
    flex: 1,
    overflowY: 'auto',
    padding: '24px 16px 8px',
    display: 'flex',
    flexDirection: 'column',
    gap: '0',
  },
  emptyState: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '16px',
    color: 'var(--text-muted)',
    textAlign: 'center',
    padding: '40px 20px',
  },
  emptyIcon: {
    fontSize: '52px',
    lineHeight: 1,
    filter: 'grayscale(0.2)',
  },
  emptyTitle: {
    fontSize: '20px',
    fontWeight: 600,
    color: 'var(--text-primary)',
  },
  emptySubtitle: {
    fontSize: '14px',
    color: 'var(--text-muted)',
    maxWidth: '400px',
    lineHeight: 1.6,
  },
  suggestionList: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
    justifyContent: 'center',
    marginTop: '8px',
  },
  suggestionChip: {
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: '20px',
    padding: '6px 14px',
    fontSize: '13px',
    color: 'var(--text-muted)',
    cursor: 'pointer',
    transition: 'border-color 0.2s, color 0.2s',
  },
  typingIndicator: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '10px 16px',
    color: 'var(--text-muted)',
    fontSize: '13px',
  },
  inputWrapper: {
    flexShrink: 0,
    borderTop: '1px solid var(--border)',
    backgroundColor: 'var(--bg-primary)',
    padding: '12px 16px 16px',
  },
};

/** Starter prompt suggestions shown when no messages exist */
const SUGGESTIONS = [
  'Explain this error: TypeError: cannot read property',
  'Review my Python function for bugs',
  'Optimize this SQL query',
  'What does this regex do?',
];

/**
 * ChatWindow — Main chat container component.
 * Manages message list, auto-scrolling, typing indicator, and dialog overlay.
 */
export default function ChatWindow() {
  const { messages, isLoading, pendingApproval, sendMessage, approveAction } =
    useChat();

  /** Ref for the scrollable messages container */
  const messagesEndRef = useRef(null);
  const scrollContainerRef = useRef(null);

  // ── Auto-scroll to bottom whenever messages change ─────────────────────
  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  // Check if the last message is still streaming (used for typing indicator)
  const lastMessage = messages[messages.length - 1];
  const isStreaming = isLoading && lastMessage?.status === 'streaming';

  /**
   * Handle a click on a suggestion chip.
   * @param {string} text
   */
  const handleSuggestion = (text) => {
    if (!isLoading) sendMessage(text);
  };

  return (
    <div style={styles.container}>
      {/* ─── Messages List ───────────────────────────────────────────────── */}
      <div style={styles.messagesArea} ref={scrollContainerRef}>
        {messages.length === 0 ? (
          /* Empty state with suggestions */
          <div style={styles.emptyState}>
            <div style={styles.emptyIcon}>🤖</div>
            <div style={styles.emptyTitle}>How can I help you today?</div>
            <p style={styles.emptySubtitle}>
              Paste your error, share a code snippet, or ask anything about
              your codebase. I'll read the relevant files and reason through it.
            </p>
            <div style={styles.suggestionList}>
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  style={styles.suggestionChip}
                  onClick={() => handleSuggestion(s)}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = 'var(--accent-blue)';
                    e.currentTarget.style.color = 'var(--accent-blue)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = 'var(--border)';
                    e.currentTarget.style.color = 'var(--text-muted)';
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          /* Render each message */
          messages.map((msg) => (
            <MessageBubble key={msg.id} message={msg} />
          ))
        )}

        {/* Typing indicator: shown when loading but the assistant hasn't started
            streaming content yet (toolTrace may be accumulating) */}
        {isLoading && lastMessage?.status === 'streaming' && !lastMessage?.content && (
          <div style={styles.typingIndicator}>
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span style={{ marginLeft: '4px' }}>Agent is thinking…</span>
          </div>
        )}

        {/* Invisible anchor for auto-scroll */}
        <div ref={messagesEndRef} style={{ height: 1 }} />
      </div>

      {/* ─── Approval Dialog (modal) ─────────────────────────────────────── */}
      {pendingApproval && (
        <ApprovalDialog
          approval={pendingApproval}
          onApprove={(requestId) => approveAction(requestId, true)}
          onReject={(requestId) => approveAction(requestId, false)}
        />
      )}

      {/* ─── Input Box ───────────────────────────────────────────────────── */}
      <div style={styles.inputWrapper}>
        <InputBox onSend={sendMessage} isLoading={isLoading} />
      </div>
    </div>
  );
}
