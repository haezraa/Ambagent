import React, { useEffect, useRef } from 'react';
import { useChat } from '../hooks/useChat.js';
import MessageBubble from './MessageBubble.jsx';
import ApprovalDialog from './ApprovalDialog.jsx';
import InputBox from './InputBox.jsx';

const S = {
  container: { display: 'flex', flexDirection: 'column', height: '100%', minWidth: 0 },
  header: {
    flexShrink: 0,
    padding: '14px 24px',
    borderBottom: '1px solid var(--border)',
    backgroundColor: 'var(--navy)',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
  headerTitle: { fontSize: '14px', fontWeight: 600, color: 'var(--cream)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  statusDot: { width: '7px', height: '7px', borderRadius: '50%', backgroundColor: 'var(--coral)', boxShadow: '0 0 6px var(--coral)', flexShrink: 0 },
  statusLabel: { fontSize: '12px', color: 'var(--cream-muted)', fontWeight: 500 },
  messages: {
    flex: 1,
    overflowY: 'auto',
    padding: '24px 20px 8px',
    display: 'flex',
    flexDirection: 'column',
    gap: 0,
  },
  empty: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '14px',
    color: 'var(--cream-muted)',
    textAlign: 'center',
    padding: '40px 20px',
  },
  emptyLogo: {
    width: '56px',
    height: '56px',
    borderRadius: '16px',
    backgroundColor: 'rgba(255,107,91,0.15)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: '19px', fontWeight: 600, color: 'var(--cream)' },
  emptySubtitle: { fontSize: '13.5px', maxWidth: '380px', lineHeight: 1.65 },
  chips: { display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center', marginTop: '4px' },
  chip: {
    background: 'rgba(244,237,224,0.07)',
    border: '1px solid var(--border)',
    borderRadius: '20px',
    padding: '6px 14px',
    fontSize: '13px',
    color: 'var(--cream-muted)',
    cursor: 'pointer',
    transition: 'border-color 0.15s, color 0.15s',
    fontFamily: 'inherit',
  },
  typingRow: { display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 4px', color: 'var(--cream-muted)', fontSize: '13px' },
  inputWrap: {
    flexShrink: 0,
    borderTop: '1px solid var(--border)',
    backgroundColor: 'var(--navy)',
    padding: '12px 20px 16px',
  },
};

const SUGGESTIONS = [
  'Lihat struktur direktori project ini',
  'Baca file src/app.js dan jelaskan',
  'Buat file README.md baru',
  'Jalankan npm install',
];

export default function ChatWindow({ sessionId, sessionTitle, onSessionCreated }) {
  const { messages, isLoading, pendingApproval, sendMessage, approveAction, loadHistory, setMessages } =
    useChat({ sessionId, onSessionCreated });

  const messagesEndRef = useRef(null);

  // Load history when session switches
  useEffect(() => {
    setMessages([]);
    if (sessionId) {
      loadHistory(sessionId);
    }
  }, [sessionId]);

  // Auto-scroll
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const lastMessage = messages[messages.length - 1];

  return (
    <div style={S.container}>
      {/* Header */}
      <div style={S.header}>
        <span style={S.headerTitle}>{sessionTitle || 'Ambagent — Asisten Coding Aktif'}</span>
        <div style={S.statusDot} />
        <span style={S.statusLabel}>Online</span>
      </div>

      {/* Messages */}
      <div style={S.messages}>
        {messages.length === 0 ? (
          <div style={S.empty}>
            <div style={S.emptyLogo}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--coral)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>
              </svg>
            </div>
            <div style={S.emptyTitle}>Halo! Saya Ambagent</div>
            <p style={S.emptySubtitle}>
              Asisten coding aktif yang bisa membaca, menulis, dan menjalankan perintah di project kamu. Semua aksi berbahaya butuh persetujuanmu.
            </p>
            <div style={S.chips}>
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  style={S.chip}
                  onClick={() => !isLoading && sendMessage(s)}
                  onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--coral)'; e.currentTarget.style.color = 'var(--cream)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.color = 'var(--cream-muted)'; }}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => <MessageBubble key={msg.id} message={msg} />)
        )}

        {isLoading && lastMessage?.status === 'streaming' && !lastMessage?.content && (
          <div style={S.typingRow}>
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span style={{ marginLeft: '4px' }}>Agent sedang berpikir…</span>
          </div>
        )}
        <div ref={messagesEndRef} style={{ height: 1 }} />
      </div>

      {/* Approval dialog */}
      {pendingApproval && (
        <ApprovalDialog
          approval={pendingApproval}
          onApprove={(id) => approveAction(id, true)}
          onReject={(id) => approveAction(id, false)}
        />
      )}

      {/* Input */}
      <div style={S.inputWrap}>
        <InputBox onSend={sendMessage} isLoading={isLoading} />
      </div>
    </div>
  );
}
