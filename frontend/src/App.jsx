import React from 'react';
import ChatWindow from './components/ChatWindow.jsx';

const styles = {
  app: {
    display: 'flex',
    flexDirection: 'column',
    height: '100vh',
    backgroundColor: 'var(--bg-primary)',
    overflow: 'hidden',
  },
  header: {
    flexShrink: 0,
    borderBottom: '1px solid var(--border)',
    backgroundColor: 'var(--bg-card)',
    padding: '12px 24px',
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
  headerLeft: {
    display: 'flex',
    flexDirection: 'column',
  },
  title: {
    fontSize: '17px',
    fontWeight: 700,
    color: 'var(--text-primary)',
    lineHeight: 1.3,
    letterSpacing: '-0.3px',
  },
  subtitle: {
    fontSize: '12px',
    color: 'var(--text-muted)',
    marginTop: '2px',
  },
  statusDot: {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    backgroundColor: 'var(--accent-green)',
    boxShadow: '0 0 6px var(--accent-green)',
    marginLeft: 'auto',
    flexShrink: 0,
  },
  statusLabel: {
    fontSize: '12px',
    color: 'var(--accent-green)',
    fontWeight: 500,
  },
  main: {
    flex: 1,
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
  },
};

/**
 * Root application component.
 * Renders the global header and the main ChatWindow.
 */
export default function App() {
  return (
    <div style={styles.app}>
      {/* ─── Header ─────────────────────────────────────────────────────── */}
      <header style={styles.header}>
        <div style={styles.headerLeft}>
          <span style={styles.title}>🤖 CodingAssistant Agent</span>
          <span style={styles.subtitle}>Read-Only · Powered by Local LLM</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto' }}>
          <div style={styles.statusDot} />
          <span style={styles.statusLabel}>Online</span>
        </div>
      </header>

      {/* ─── Chat Area ───────────────────────────────────────────────────── */}
      <main style={styles.main}>
        <ChatWindow />
      </main>
    </div>
  );
}
