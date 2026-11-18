import React, { useEffect, useCallback, useState } from 'react';
import Sidebar from './components/Sidebar.jsx';
import ChatWindow from './components/ChatWindow.jsx';
import { useSessions } from './hooks/useSessions.js';

const SIDEBAR_WIDTH = 248;

const S = {
  app: { display: 'flex', height: '100vh', backgroundColor: 'var(--bg-primary)', overflow: 'hidden' },
  // Collapsing animates the wrapper's width; the sidebar itself keeps its
  // natural width so its contents do not reflow mid-transition.
  // `display: flex` here is what lets <aside> stretch to the full height —
  // without it the aside is a block child and only grows to its content,
  // leaving the sidebar colour cut off part-way down the screen.
  sidebarWrap: {
    display: 'flex',
    height: '100%',
    width: `${SIDEBAR_WIDTH}px`,
    flexShrink: 0,
    overflow: 'hidden',
    transition: 'width 0.22s ease, opacity 0.22s ease',
  },
  sidebarWrapCollapsed: { width: '0px', opacity: 0, pointerEvents: 'none' },
  main: { flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' },
};

export default function App() {
  const {
    sessions, activeId, setActiveId,
    fetchSessions, searchSessions, applyAutoTitle,
    renameSession, setPinned, deleteSession, updateWorkspace,
  } = useSessions();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Load sessions on mount
  useEffect(() => { fetchSessions(); }, [fetchSessions]);

  const activeSession = sessions.find((s) => s.id === activeId) || null;

  // New chat is a local draft: no DB row until the first message is sent.
  const handleNewChat = useCallback(() => {
    setActiveId(null);
  }, [setActiveId]);

  // Select existing session
  const handleSelectSession = useCallback((id) => {
    setActiveId(id);
  }, [setActiveId]);

  // Delete a session
  const handleDeleteSession = useCallback(async (id) => {
    await deleteSession(id);
  }, [deleteSession]);

  // Called when backend creates a session automatically (no sessionId sent)
  const handleSessionCreated = useCallback((id) => {
    setActiveId(id);
    fetchSessions(); // refresh list
  }, [setActiveId, fetchSessions]);

  return (
    <div style={S.app}>
      <div style={{ ...S.sidebarWrap, ...(sidebarCollapsed ? S.sidebarWrapCollapsed : {}) }}>
        <Sidebar
          sessions={sessions}
          activeId={activeId}
          onNewChat={handleNewChat}
          onSelectSession={handleSelectSession}
          onRenameSession={renameSession}
          onTogglePin={setPinned}
          onDeleteSession={handleDeleteSession}
          onSearchSessions={searchSessions}
          onCollapse={() => setSidebarCollapsed(true)}
        />
      </div>
      <main style={S.main}>
        <ChatWindow
          sessionId={activeId}
          sessionTitle={activeSession?.title}
          projectPath={activeSession?.project_path || null}
          onWorkspaceChange={updateWorkspace}
          onSessionCreated={handleSessionCreated}
          onAutoTitle={applyAutoTitle}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={() => setSidebarCollapsed(false)}
        />
      </main>
    </div>
  );
}
