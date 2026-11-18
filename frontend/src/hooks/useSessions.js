import { useState, useCallback } from 'react';

const API = '/api';

export function useSessions() {
  const [sessions, setSessions] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [loading, setLoading] = useState(false);

  const fetchSessions = useCallback(async () => {
    try {
      const r = await fetch(`${API}/sessions`);
      const data = await r.json();
      setSessions(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('[useSessions] fetch error:', err);
    }
  }, []);

  const createSession = useCallback(async (title = 'New Chat') => {
    try {
      const r = await fetch(`${API}/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title }),
      });
      const session = await r.json();
      setSessions((prev) => [session, ...prev]);
      setActiveId(session.id);
      return session;
    } catch (err) {
      console.error('[useSessions] create error:', err);
      return null;
    }
  }, []);

  /**
   * Search sessions by title + message content.
   * An empty query resolves to the plain session list.
   */
  const searchSessions = useCallback(async (query) => {
    const q = String(query || '').trim();
    try {
      const r = await fetch(q ? `${API}/sessions?q=${encodeURIComponent(q)}` : `${API}/sessions`);
      const data = await r.json();
      return Array.isArray(data) ? data : [];
    } catch (err) {
      console.error('[useSessions] search error:', err);
      return [];
    }
  }, []);

  /** Reflect a backend auto-title without a full list refetch. */
  const applyAutoTitle = useCallback((id, title) => {
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title } : s)));
  }, []);

  const renameSession = useCallback(async (id, title) => {
    const clean = String(title || '').trim();
    if (!clean) return;
    try {
      const r = await fetch(`${API}/sessions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: clean }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title: clean } : s)));
    } catch (err) {
      console.error('[useSessions] rename error:', err);
    }
  }, []);

  /** Pin / unpin a session. Pinned sessions sort above the history list. */
  const setPinned = useCallback(async (id, isPinned) => {
    try {
      const r = await fetch(`${API}/sessions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_pinned: isPinned }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setSessions((prev) => {
        const next = prev.map((s) => (s.id === id ? { ...s, is_pinned: isPinned } : s));
        // Keep the list ordered the way the backend returns it.
        return next.sort((a, b) => {
          if (Boolean(a.is_pinned) !== Boolean(b.is_pinned)) return a.is_pinned ? -1 : 1;
          return new Date(b.updated_at || 0) - new Date(a.updated_at || 0);
        });
      });
    } catch (err) {
      console.error('[useSessions] setPinned error:', err);
    }
  }, []);

  const deleteSession = useCallback(async (id) => {
    try {
      await fetch(`${API}/sessions/${id}`, { method: 'DELETE' });
      setSessions((prev) => prev.filter((s) => s.id !== id));
      setActiveId((prev) => (prev === id ? null : prev));
    } catch (err) {
      console.error('[useSessions] delete error:', err);
    }
  }, []);

  /**
   * Change the project workspace of a session.
   * Returns { ok: true, projectPath } or { ok: false, error }.
   */
  const updateWorkspace = useCallback(async (id, projectPath) => {
    try {
      const r = await fetch(`${API}/sessions/${id}/workspace`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectPath }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        return { ok: false, error: data.error || `HTTP ${r.status}` };
      }
      setSessions((prev) =>
        prev.map((s) => (s.id === id ? { ...s, project_path: data.projectPath } : s))
      );
      return { ok: true, projectPath: data.projectPath };
    } catch (err) {
      console.error('[useSessions] updateWorkspace error:', err);
      return { ok: false, error: err.message };
    }
  }, []);

  return {
    sessions, activeId, loading,
    setActiveId, setLoading,
    fetchSessions, searchSessions, applyAutoTitle,
    createSession, renameSession, setPinned, deleteSession, updateWorkspace,
  };
}
