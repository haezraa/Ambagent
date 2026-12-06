import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useChat } from '../hooks/useChat.js';
import MessageBubble from './MessageBubble.jsx';
import ApprovalDialog from './ApprovalDialog.jsx';
import InputBox from './InputBox.jsx';
import RightFileSidebar from './RightFileSidebar.jsx';
import WorkspaceModal from './WorkspaceModal.jsx';
import ModelModal from './ModelModal.jsx';
import { mutationCount } from '../utils/agentSteps.js';
import { APPROVAL_MODE_KEY, isValidApprovalMode, resolveApprovalMode, syncedApprovalMode } from '../utils/approvalMode.js';

const FILE_PANEL_KEY = 'ambagent.filePanel';

// Folder icon (SVG inline, thesvg.org style)
const IconFolder = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
  </svg>
);

// Fallback mark, used when /ambagent-icon.png cannot be loaded
const FallbackMark = ({ size = 40 }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
    <rect x="4" y="4" width="56" height="56" rx="16" fill="#111113" stroke="currentColor" strokeWidth="3" />
    <path d="M22 22 L34 32 L22 42" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M38 42 H46" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
  </svg>
);

// Sidebar toggle (shown in the header only once the sidebar is collapsed)
const IconSidebar = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="16" rx="2"/><line x1="9" y1="4" x2="9" y2="20"/>
  </svg>
);

// Mirror of IconSidebar: the file panel hugs the right edge.
const IconPanelRight = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="16" rx="2"/><line x1="15" y1="4" x2="15" y2="20"/>
  </svg>
);

const S = {
  shell: { display: 'flex', height: '100%', minWidth: 0, overflow: 'hidden' },
  container: { display: 'flex', flexDirection: 'column', flex: 1, height: '100%', minWidth: 0, background: 'var(--bg-primary)' },
  panelToggleActive: { color: 'var(--text-primary)', background: 'rgba(255,255,255,0.08)' },
  header: {
    flexShrink: 0,
    padding: '14px 24px',
    borderBottom: '1px solid var(--border)',
    backgroundColor: 'var(--bg-primary)',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
  sidebarToggle: {
    flexShrink: 0,
    width: '30px',
    height: '30px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'transparent',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    color: 'var(--text-muted)',
    cursor: 'pointer',
    padding: 0,
    transition: 'background 0.15s, color 0.15s',
  },
  headerTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: '14px',
    fontWeight: 600,
    color: 'var(--text-primary)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  workspaceBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    maxWidth: '260px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    padding: '4px 10px',
    color: 'var(--text-muted)',
    fontSize: '12px',
    fontWeight: 500,
    fontFamily: 'inherit',
    cursor: 'pointer',
    flexShrink: 0,
    transition: 'border-color 0.15s, color 0.15s, background 0.15s',
  },
  workspaceName: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  messages: {
    flex: 1,
    overflowY: 'auto',
    padding: '24px 20px 8px',
    display: 'flex',
    flexDirection: 'column',
  },
  // Welcome / empty state
  emptyArea: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px 20px 64px',
    gap: '28px',
  },
  emptyRow: { display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', justifyContent: 'center' },
  emptyIcon: { height: '28px', width: 'auto', objectFit: 'contain', display: 'block', color: 'var(--text-primary)' },
  emptyTitle: {
    fontSize: '26px',
    fontWeight: 600,
    color: 'var(--text-primary)',
    letterSpacing: '-0.02em',
    lineHeight: 1.25,
  },
  emptyInput: { width: '100%', maxWidth: '768px' },
  typingRow: { display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 4px', color: 'var(--text-muted)', fontSize: '13px' },
  // Placeholder bars shown while a session's history loads.
  skeletonRow: { padding: '8px 4px' },
  skeletonBar: {
    height: '13px',
    borderRadius: '6px',
    background: 'rgba(255,255,255,0.06)',
    animation: 'skeletonPulse 1.4s ease-in-out infinite',
  },
  inputWrap: {
    flexShrink: 0,
    padding: '8px 20px 18px',
    background: 'var(--bg-primary)',
  },
  inputInner: { width: '100%', maxWidth: '820px', margin: '0 auto' },
};

export default function ChatWindow({
  sessionId, sessionTitle, projectPath, onWorkspaceChange, onSessionCreated, onAutoTitle,
  sidebarCollapsed, onToggleSidebar, uiPrefs = null, defaultApprovalMode = null,
  approvalResetToken = 0,
  onApprovalModeChange = null,
}) {
  const [approvalMode, setApprovalMode] = useState(() => {
    try {
      return resolveApprovalMode(defaultApprovalMode, localStorage.getItem(APPROVAL_MODE_KEY));
    } catch (_) {
      return resolveApprovalMode(defaultApprovalMode);
    }
  });
  // appSettings.defaultApprovalMode adalah sumber kebenaran: berlaku saat mount,
  // setelah Simpan di Pengaturan, dan saat + New Chat. Pilihan manual dari pill
  // bertahan hanya sampai salah satu momen itu.
  useEffect(() => {
    const next = syncedApprovalMode(defaultApprovalMode);
    if (!next) return;
    setApprovalMode(next);
    try { localStorage.setItem(APPROVAL_MODE_KEY, next); } catch (_) { /* private mode */ }
  }, [defaultApprovalMode, approvalResetToken]);
  const handleApprovalModeChange = useCallback((mode) => {
    setApprovalMode(mode);
    try { localStorage.setItem(APPROVAL_MODE_KEY, mode); } catch (_) { /* private mode */ }
    onApprovalModeChange?.(mode); // simpan sebagai default aplikasi (two-way sync)
  }, [onApprovalModeChange]);

  const { messages, isLoading, isLoadingHistory, pendingApproval, sendMessage, stopGeneration, approveAction, loadHistory, shouldSkipHistoryLoad, editMessage, retryMessage } =
    useChat({ sessionId, onSessionCreated, onAutoTitle, approvalMode, uiPrefs });

  const messagesEndRef = useRef(null);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [llm, setLlm] = useState(null);
  const [iconBroken, setIconBroken] = useState(false);
  // Folder chosen while the chat is still a draft (no session row yet).
  const [draftProjectPath, setDraftProjectPath] = useState(null);
  // Right-hand file panel — closed by default so the chat keeps its room.
  const [filePanelOpen, setFilePanelOpen] = useState(() => localStorage.getItem(FILE_PANEL_KEY) === '1');
  const [fileRefreshKey, setFileRefreshKey] = useState(0);
  const [openFileRequest, setOpenFileRequest] = useState(null);
  const [mentionRequest, setMentionRequest] = useState(null);

  const toggleFilePanel = useCallback(() => {
    setFilePanelOpen((open) => {
      localStorage.setItem(FILE_PANEL_KEY, open ? '0' : '1');
      return !open;
    });
  }, []);

  // A blue path in the timeline: open the panel on that file.
  const openFileInPanel = useCallback((path) => {
    if (!path) return;
    setFilePanelOpen(true);
    localStorage.setItem(FILE_PANEL_KEY, '1');
    setOpenFileRequest({ path, at: Date.now() });
  }, []);

  const mentionFile = useCallback((path) => setMentionRequest({ path, at: Date.now() }), []);
  const refreshFiles = useCallback(() => setFileRefreshKey((n) => n + 1), []);

  useEffect(() => {
    if (sessionId) setDraftProjectPath(null);   // once persisted, the session owns it
  }, [sessionId]);

  const loadLlm = useCallback(async () => {
    try {
      const r = await fetch('/api/settings/llm');
      if (!r.ok) return;
      setLlm(await r.json());
    } catch (_) { /* badge simply stays generic */ }
  }, []);

  useEffect(() => { loadLlm(); }, [loadLlm]);

  // "Ollama · qwen2.5-coder:7b" — parentheticals dropped to save space.
  const llmLabel = llm
    ? `${(llm.providers?.find((p) => p.id === llm.activeProvider)?.label || llm.activeProvider).replace(/\s*\(.*?\)\s*/g, '')} · ${llm.activeModel}`
    : 'Model';

  // Draft chats display the folder picked before the first message.
  const effectiveProjectPath = sessionId ? projectPath : draftProjectPath;

  // Last segment of the active workspace path (e.g. "WebSaya").
  const workspaceLabel = effectiveProjectPath
    ? (effectiveProjectPath.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || effectiveProjectPath)
    : null;

  // Load history when session switches — but never for a session this very
  // stream just created: the optimistic messages are the source of truth then.
  // loadHistory clears and repopulates `messages` itself; clearing here too
  // would cause an extra empty render (and a welcome-screen flash).
  useEffect(() => {
    if (shouldSkipHistoryLoad(sessionId)) return;
    loadHistory(sessionId);
  }, [sessionId]);

  // Auto-scroll
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const lastMessage = messages[messages.length - 1];
  // The welcome screen is a "this conversation is genuinely empty" signal, not
  // a loading state — showing it mid-switch is what made it blink. While the
  // history request is in flight we hold a neutral pane instead.
  const showWelcome = messages.length === 0 && !isLoadingHistory && !isLoading;
  const showHistorySkeleton = isLoadingHistory && messages.length === 0;

  // Agent finished a write/edit/delete → the tree (and the open file) on disk
  // changed. `mutationCount` only ever grows, so a change means "refetch".
  const mutations = mutationCount(messages);
  const lastMutationsRef = useRef(mutations);
  useEffect(() => {
    if (mutations === lastMutationsRef.current) return;
    lastMutationsRef.current = mutations;
    setFileRefreshKey((n) => n + 1);
  }, [mutations]);

  const inputBox = (
    <InputBox
      onSend={(text, images) => sendMessage(text, images, draftProjectPath)}
      onStop={stopGeneration}
      isLoading={isLoading}
      activeProvider={llm?.activeProvider}
      activeModel={llm?.activeModel}
      modelLabel={llmLabel}
      onOpenModelSettings={() => setModelOpen(true)}
      approvalMode={approvalMode}
      onApprovalModeChange={handleApprovalModeChange}
      mentionSource={{ sessionId, projectPath: effectiveProjectPath }}
      mentionRequest={mentionRequest}
    />
  );

  return (
    <div style={S.shell}>
    <div style={S.container}>
      {/* Header */}
      <div style={S.header}>
        {sidebarCollapsed && (
          <button
            style={S.sidebarToggle}
            onClick={onToggleSidebar}
            title="Tampilkan sidebar"
            aria-label="Tampilkan sidebar"
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
              e.currentTarget.style.color = 'var(--text-primary)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.color = 'var(--text-muted)';
            }}
          >
            <IconSidebar />
          </button>
        )}
        <span style={S.headerTitle}>{sessionTitle || 'Ambagent — Asisten Coding Aktif'}</span>

        {/* Workspace selector */}
        <button
          style={S.workspaceBtn}
          onClick={() => setWorkspaceOpen(true)}
          title={effectiveProjectPath || 'Pilih folder proyek untuk sesi ini'}
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = 'var(--border-strong)';
            e.currentTarget.style.color = 'var(--text-primary)';
            e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = 'var(--border)';
            e.currentTarget.style.color = 'var(--text-muted)';
            e.currentTarget.style.background = 'rgba(255,255,255,0.04)';
          }}
        >
          <IconFolder />
          <span style={S.workspaceName}>{workspaceLabel || 'Pilih workspace'}</span>
        </button>

        {/* File panel toggle — sits just left of the workspace badge */}
        <button
          style={{ ...S.sidebarToggle, ...(filePanelOpen ? S.panelToggleActive : null) }}
          onClick={toggleFilePanel}
          title={filePanelOpen ? 'Sembunyikan panel file' : 'Tampilkan panel file & kode'}
          aria-label={filePanelOpen ? 'Sembunyikan panel file' : 'Tampilkan panel file & kode'}
          aria-pressed={filePanelOpen}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
            e.currentTarget.style.color = 'var(--text-primary)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = filePanelOpen ? 'rgba(255,255,255,0.08)' : 'transparent';
            e.currentTarget.style.color = filePanelOpen ? 'var(--text-primary)' : 'var(--text-muted)';
          }}
        >
          <IconPanelRight />
        </button>
      </div>

      {showWelcome ? (
        /* Centered welcome + input card */
        <div style={S.emptyArea}>
          <div style={S.emptyRow}>
            {iconBroken ? (
              <span style={S.emptyIcon}><FallbackMark size={28} /></span>
            ) : (
              <img
                src="/ambagent-icon.png"
                alt=""
                style={S.emptyIcon}
                onError={() => setIconBroken(true)}
              />
            )}
            <h1 style={S.emptyTitle}>Halo, ada yang bisa saya bantu?</h1>
          </div>
          <div style={S.emptyInput}>{inputBox}</div>
        </div>
      ) : showHistorySkeleton ? (
        /* Switched session: neutral pane while the history request resolves,
           so the welcome screen never flashes in between. */
        <>
          <div style={S.messages}>
            <div style={S.skeletonRow}><div style={{ ...S.skeletonBar, width: '42%' }} /></div>
            <div style={S.skeletonRow}><div style={{ ...S.skeletonBar, width: '68%' }} /></div>
            <div style={S.skeletonRow}><div style={{ ...S.skeletonBar, width: '55%' }} /></div>
            <div ref={messagesEndRef} style={{ height: 1 }} />
          </div>

          <div style={S.inputWrap}>
            <div style={S.inputInner}>{inputBox}</div>
          </div>
        </>
      ) : (
        <>
          <div style={S.messages}>
            {messages.map((msg) => (
              <MessageBubble
                key={msg.id}
                message={msg}
                disabled={isLoading}
                onEdit={editMessage}
                onRetry={retryMessage}
                onOpenFile={openFileInPanel}
                onRestored={refreshFiles}
                uiPrefs={uiPrefs}
              />
            ))}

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

          <div style={S.inputWrap}>
            <div style={S.inputInner}>{inputBox}</div>
          </div>
        </>
      )}

      {/* Approval dialog */}
      {pendingApproval && (
        <ApprovalDialog
          approval={pendingApproval}
          onApprove={(id) => approveAction(id, true)}
          onReject={(id) => approveAction(id, false)}
        />
      )}

      {/* Model & provider picker — opened from the input card */}
      {modelOpen && (
        <ModelModal
          onClose={() => setModelOpen(false)}
          onSaved={(data) => setLlm((prev) => (prev
            ? { ...prev, activeProvider: data.activeProvider, activeModel: data.activeModel, providers: data.providers || prev.providers }
            : prev))}
        />
      )}

      {/* Workspace picker */}
      {workspaceOpen && (
        <WorkspaceModal
          sessionId={sessionId}
          currentPath={effectiveProjectPath}
          onClose={() => setWorkspaceOpen(false)}
          onWorkspaceChange={onWorkspaceChange}
          onDraftSelect={setDraftProjectPath}
        />
      )}
    </div>

    {/* Right-hand File Explorer + Code Viewer — always mounted so the
        open/close width transition runs in both directions; `isOpen` drives
        the shell's width and its aria-hidden. */}
    <RightFileSidebar
      isOpen={filePanelOpen}
      sessionId={sessionId}
      projectPath={effectiveProjectPath}
      refreshKey={fileRefreshKey}
      openFileRequest={openFileRequest}
      onMention={mentionFile}
      onClose={toggleFilePanel}
    />
    </div>
  );
}
