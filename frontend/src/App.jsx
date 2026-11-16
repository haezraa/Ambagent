import React, { useEffect, useCallback } from 'react';
import Sidebar from './components/Sidebar.jsx';
import ChatWindow from './components/ChatWindow.jsx';
import { useSessions } from './hooks/useSessions.js';

const S = {
  app: { display: 'flex', height: '100vh', backgroundColor: 'var(--navy)', overflow: 'hidden' },
  main: { flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' },
};

export default function App() {
  const {
    sessions, activeId, setActiveId,
    fetchSessions, createSession, renameSession, deleteSession, updateWorkspace,
  } = useSessions();

  // Load sessions on mount
  useEffect(() => { fetchSessions(); }, [fetchSessions]);

  const activeSession = sessions.find((s) => s.id === activeId) || null;

  // Create new chat session
  const handleNewChat = useCallback(async () => {
    const session = await createSession('New Chat');
    if (session) setActiveId(session.id);
  }, [createSession, setActiveId]);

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
      <Sidebar
        sessions={sessions}
        activeId={activeId}
        onNewChat={handleNewChat}
        onSelectSession={handleSelectSession}
        onDeleteSession={handleDeleteSession}
      />
      <main style={S.main}>
        <ChatWindow
          key={activeId ?? 'no-session'}
          sessionId={activeId}
          sessionTitle={activeSession?.title}
          projectPath={activeSession?.project_path || null}
          onWorkspaceChange={updateWorkspace}
          onSessionCreated={handleSessionCreated}
        />
      </main>
    </div>
  );
}
