import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useChat } from '../hooks/useChat.js';
import MessageBubble from './MessageBubble.jsx';
import ApprovalDialog from './ApprovalDialog.jsx';
import InputBox from './InputBox.jsx';
import WorkspaceModal from './WorkspaceModal.jsx';
import ModelModal from './ModelModal.jsx';

// Folder icon (SVG inline, thesvg.org style)
const IconFolder = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
  </svg>
);

// Chip / AI icon (SVG inline, thesvg.org style)
const IconChip = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="4" width="16" height="16" rx="2"/>
    <rect x="9" y="9" width="6" height="6"/>
    <line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/>
    <line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/>
    <line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/>
    <line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/>
  </svg>
);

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
  headerTitle: { fontSize: '14px', fontWeight: 600, color: 'var(--cream)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  statusDot: { width: '7px', height: '7px', borderRadius: '50%', backgroundColor: 'var(--coral)', boxShadow: '0 0 6px var(--coral)', flexShrink: 0 },
  statusLabel: { fontSize: '12px', color: 'var(--cream-muted)', fontWeight: 500 },
  workspaceBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    maxWidth: '170px',
    background: 'rgba(244,237,224,0.06)',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    padding: '4px 10px',
    color: 'var(--cream-muted)',
    fontSize: '12px',
    fontWeight: 500,
    fontFamily: 'inherit',
    cursor: 'pointer',
    flexShrink: 0,
    transition: 'border-color 0.15s, color 0.15s, background 0.15s',
  },
  workspaceIcon: { color: 'var(--coral)', display: 'flex', flexShrink: 0 },
  workspaceName: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  modelBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    maxWidth: '210px',
    background: 'rgba(244,237,224,0.06)',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    padding: '4px 10px',
    color: 'var(--cream-muted)',
    fontSize: '12px',
    fontWeight: 500,
    fontFamily: 'inherit',
    cursor: 'pointer',
    flexShrink: 0,
    transition: 'border-color 0.15s, color 0.15s, background 0.15s',
  },
  modelIcon: { color: 'var(--coral)', display: 'flex', flexShrink: 0 },
  modelName: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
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

export default function ChatWindow({ sessionId, sessionTitle, projectPath, onWorkspaceChange, onSessionCreated }) {
  const { messages, isLoading, pendingApproval, sendMessage, approveAction, loadHistory, setMessages } =
    useChat({ sessionId, onSessionCreated });

  const messagesEndRef = useRef(null);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [llm, setLlm] = useState(null);

  const loadLlm = useCallback(async () => {
    try {
      const r = await fetch('/api/settings/llm');
      if (!r.ok) return;
      setLlm(await r.json());
    } catch (_) { /* header badge simply stays generic */ }
  }, []);

  useEffect(() => { loadLlm(); }, [loadLlm]);

  // "Ollama · qwen2.5-coder:7b" — parentheticals dropped to save header space.
  const llmLabel = llm
    ? `${(llm.providers?.find((p) => p.id === llm.activeProvider)?.label || llm.activeProvider).replace(/\s*\(.*?\)\s*/g, '')} · ${llm.activeModel}`
    : 'Model';

  // Last segment of the active workspace path (e.g. "WebSaya").
  const workspaceLabel = projectPath
    ? (projectPath.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || projectPath)
    : null;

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

        {/* Model & provider selector */}
        <button
          style={S.modelBtn}
          onClick={() => setModelOpen(true)}
          title="Ganti provider / model / API key"
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = 'var(--coral)';
            e.currentTarget.style.color = 'var(--cream)';
            e.currentTarget.style.background = 'rgba(255,107,91,0.08)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = 'var(--border)';
            e.currentTarget.style.color = 'var(--cream-muted)';
            e.currentTarget.style.background = 'rgba(244,237,224,0.06)';
          }}
        >
          <span style={S.modelIcon}><IconChip /></span>
          <span style={S.modelName}>{llmLabel}</span>
        </button>

        {/* Workspace selector — opens the folder picker */}
        <button
          style={S.workspaceBtn}
          onClick={() => setWorkspaceOpen(true)}
          title={projectPath || 'Pilih folder proyek untuk sesi ini'}
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = 'var(--coral)';
            e.currentTarget.style.color = 'var(--cream)';
            e.currentTarget.style.background = 'rgba(255,107,91,0.08)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = 'var(--border)';
            e.currentTarget.style.color = 'var(--cream-muted)';
            e.currentTarget.style.background = 'rgba(244,237,224,0.06)';
          }}
        >
          <span style={S.workspaceIcon}><IconFolder /></span>
          <span style={S.workspaceName}>{workspaceLabel || 'Pilih workspace'}</span>
        </button>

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

      {/* Model & provider picker */}
      {modelOpen && (
        <ModelModal
          onClose={() => setModelOpen(false)}
          onSaved={(data) => setLlm((prev) => (prev ? { ...prev, activeProvider: data.activeProvider, activeModel: data.activeModel, providers: data.providers || prev.providers } : prev))}
        />
      )}

      {/* Workspace picker */}
      {workspaceOpen && (
        <WorkspaceModal
          sessionId={sessionId}
          currentPath={projectPath}
          onClose={() => setWorkspaceOpen(false)}
          onWorkspaceChange={onWorkspaceChange}
        />
      )}

      {/* Input */}
      <div style={S.inputWrap}>
        <InputBox
          onSend={sendMessage}
          isLoading={isLoading}
          activeProvider={llm?.activeProvider}
          activeModel={llm?.activeModel}
        />
      </div>
    </div>
  );
}
