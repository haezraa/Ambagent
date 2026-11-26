/**
 * RightFileSidebar — right-hand File Explorer + Code Viewer.
 *
 * Split vertically: the directory tree on top (loaded one folder at a time
 * from `/api/fs/tree`), the selected file underneath (`/api/fs/read`).
 *
 * Props
 *   sessionId        active session (the server resolves its project folder)
 *   projectPath      fallback when there is no persisted session yet
 *   refreshKey       changes whenever the agent wrote a file or a snapshot was
 *                    restored — the tree and the open file are refetched
 *   openFileRequest  { path, at } pushed in by clicking a path in the timeline
 *   onMention        inserts `@path` into the chat input
 *   onClose          hides the panel (the header toggle keeps the state)
 *   isOpen           false slides the shell shut (it stays mounted, so the
 *                    width transition runs in both directions)
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { ancestorDirs, baseFolderName, flattenTree, formatSize, languageForPath } from '../utils/fileTree.js';

const PANEL_WIDTH = 360;

// Open/close motion — same duration + curve as the left sidebar wrapper in
// App.jsx (`sidebarWrap`), so both panels feel identical. `visibility` rides
// along so the panel leaves the tab order only once the slide finishes.
const PANEL_MOTION = 'width 0.22s ease, opacity 0.22s ease, visibility 0.22s ease';

const S = {
  // Outer shell: the only element whose width animates. The `panel` inside
  // keeps its fixed width, so the tree and the code viewer never squish or
  // re-wrap mid-transition.
  shell: {
    width: `${PANEL_WIDTH}px`, height: '100%', flexShrink: 0, display: 'flex',
    overflow: 'hidden', opacity: 1, visibility: 'visible', transition: PANEL_MOTION,
  },
  shellClosed: { width: '0px', opacity: 0, visibility: 'hidden', pointerEvents: 'none' },
  panel: {
    width: `${PANEL_WIDTH}px`, flexShrink: 0, display: 'flex', flexDirection: 'column', minHeight: 0,
    background: 'var(--bg-card, #1c1c1f)', borderLeft: '1px solid var(--border, rgba(255,255,255,0.08))',
    color: 'var(--text-primary, #e4e4e7)', fontSize: '13px',
  },
  head: {
    display: 'flex', alignItems: 'center', gap: '6px', padding: '10px 10px 8px 12px',
    borderBottom: '1px solid var(--border, rgba(255,255,255,0.08))',
  },
  title: {
    flex: 1, minWidth: 0, fontWeight: 600, fontSize: '12.5px', letterSpacing: '0.02em',
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
  },
  iconBtn: {
    width: '24px', height: '24px', padding: 0, display: 'inline-flex', alignItems: 'center',
    justifyContent: 'center', border: 'none', background: 'transparent', borderRadius: '6px',
    color: 'var(--text-muted, #71717a)', cursor: 'pointer',
  },
  filter: {
    margin: '8px 12px', padding: '6px 9px', borderRadius: '7px', fontSize: '12px',
    background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border, rgba(255,255,255,0.08))',
    color: 'var(--text-primary, #e4e4e7)', outline: 'none', width: 'auto',
  },
  tree: { flex: '1 1 40%', minHeight: '120px', overflow: 'auto', padding: '0 6px 8px' },
  row: {
    display: 'flex', alignItems: 'center', gap: '5px', width: '100%', padding: '3px 8px',
    border: 'none', background: 'transparent', borderRadius: '6px', cursor: 'pointer',
    color: 'inherit', font: 'inherit', textAlign: 'left', lineHeight: '1.5',
  },
  rowActive: { background: 'rgba(255,255,255,0.08)', color: '#fff' },
  glyph: { display: 'inline-flex', width: '12px', color: 'var(--text-muted, #71717a)', flexShrink: 0 },
  name: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  viewer: {
    flex: '1 1 60%', minHeight: '140px', display: 'flex', flexDirection: 'column',
    borderTop: '1px solid var(--border, rgba(255,255,255,0.08))',
  },
  viewerHead: {
    display: 'flex', alignItems: 'center', gap: '6px', padding: '7px 8px 7px 12px',
    borderBottom: '1px solid var(--border, rgba(255,255,255,0.08))',
  },
  viewerPath: {
    flex: 1, minWidth: 0, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '11.5px',
    color: 'var(--text-primary, #e4e4e7)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
  },
  chip: {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '10.5px',
    color: 'var(--text-muted, #71717a)', whiteSpace: 'nowrap',
  },
  actionBtn: {
    padding: '3px 8px', border: '1px solid var(--border, rgba(255,255,255,0.08))',
    background: 'rgba(255,255,255,0.03)', borderRadius: '6px', color: 'var(--text-primary, #e4e4e7)',
    fontSize: '11px', cursor: 'pointer', whiteSpace: 'nowrap',
  },
  code: { flex: 1, minHeight: 0, overflow: 'auto', fontSize: 'var(--code-font-size, 12.5px)' },
  hint: { padding: '12px', color: 'var(--text-muted, #71717a)', fontSize: '12px', lineHeight: '1.6' },
  error: { padding: '10px 12px', color: 'var(--danger, #ef4444)', fontSize: '12px' },
};

const ICON = {
  width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round',
  'aria-hidden': true, focusable: 'false',
};

const Chevron = ({ open }) => (
  <svg {...ICON} style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 0.12s' }}>
    <polyline points="9 6 15 12 9 18" />
  </svg>
);

const FileGlyph = () => (
  <svg {...ICON}>
    <path d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9l-6-6z" />
  </svg>
);

const RefreshGlyph = () => (
  <svg {...ICON}>
    <polyline points="21 4 21 10 15 10" />
    <path d="M3.5 10a9 9 0 0 1 14.9-3.4L21 10M20.5 14a9 9 0 0 1-14.9 3.4L3 14" />
  </svg>
);

const CloseGlyph = () => (
  <svg {...ICON}>
    <line x1="6" y1="6" x2="18" y2="18" />
    <line x1="18" y1="6" x2="6" y2="18" />
  </svg>
);

export default function RightFileSidebar({
  sessionId, projectPath, refreshKey = 0, openFileRequest = null, onMention, onClose, isOpen = true,
}) {
  const [dirs, setDirs] = useState({});
  const [expanded, setExpanded] = useState(() => new Set());
  const [filter, setFilter] = useState('');
  const [rootPath, setRootPath] = useState(projectPath || '');
  const [file, setFile] = useState(null);
  const [openLoading, setOpenLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [tick, setTick] = useState(0);

  const openPathRef = useRef(null);

  // The server takes either the session (it knows the folder) or a raw path.
  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (sessionId) params.set('sessionId', sessionId);
    else if (projectPath) params.set('projectPath', projectPath);
    return params;
  }, [sessionId, projectPath]);

  const loadDir = useCallback(async (dir) => {
    const params = new URLSearchParams(query);
    if (dir) params.set('dir', dir);
    const res = await fetch(`/api/fs/tree?${params.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal memuat folder.');
    setRootPath(data.root || '');
    setDirs((prev) => ({ ...prev, [dir]: data.entries || [] }));
  }, [query]);

  const openFile = useCallback(async (relPath) => {
    if (!relPath) return;
    openPathRef.current = relPath;
    setOpenLoading(true);
    try {
      const params = new URLSearchParams(query);
      params.set('path', relPath);
      const res = await fetch(`/api/fs/read?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal membuka file.');
      setFile(data);
      setError('');
    } catch (err) {
      setFile(null);
      setError(err.message);
    } finally {
      setOpenLoading(false);
    }
  }, [query]);

  // Another workspace → the old tree is meaningless.
  useEffect(() => {
    setDirs({});
    setExpanded(new Set());
    setFile(null);
    setError('');
    openPathRef.current = null;
  }, [query]);

  // Mount, expanding a folder, pressing Refresh and every agent write all land
  // here: reload the levels we show, plus the file currently on screen.
  useEffect(() => {
    if (!isOpen) return undefined;        // mounted but hidden: no requests
    let cancelled = false;
    Promise.all(['', ...expanded].map(loadDir))
      .then(() => { if (!cancelled) setError(''); })
      .catch((err) => { if (!cancelled) setError(err.message); });
    if (openPathRef.current) openFile(openPathRef.current);
    return () => { cancelled = true; };
  }, [isOpen, loadDir, openFile, refreshKey, expanded, tick]);

  // A blue path in the timeline was clicked: reveal its folders and load it.
  const requestedPath = openFileRequest?.path;
  const requestedAt = openFileRequest?.at;
  useEffect(() => {
    if (!isOpen || !requestedPath) return;
    setExpanded((prev) => new Set([...prev, ...ancestorDirs(requestedPath)]));
    openFile(requestedPath);
  }, [isOpen, requestedPath, requestedAt, openFile]);

  const toggleDir = (dirPath) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  const copyFile = async () => {
    try {
      await navigator.clipboard.writeText(file?.content ?? '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (_) {
      setError('Gagal menyalin isi file.');
    }
  };

  const rows = useMemo(() => flattenTree(dirs, expanded, filter), [dirs, expanded, filter]);
  const linesLabel = file && !file.isBinary ? `${file.lineCount} lines` : '';
  const sizeLabel = file ? formatSize(file.size) : '';

  return (
    <aside
      style={{ ...S.shell, ...(isOpen ? null : S.shellClosed) }}
      className="panel-anim"
      aria-label="Panel file"
      aria-hidden={!isOpen}
    >
      <div style={S.panel}>
        <div style={S.head}>
          <span style={S.title} title={rootPath}>{baseFolderName(rootPath) || 'Workspace'}</span>
          <button type="button" style={S.iconBtn} title="Segarkan" aria-label="Segarkan" onClick={() => setTick((n) => n + 1)}>
            <RefreshGlyph />
          </button>
          {onClose && (
            <button type="button" style={S.iconBtn} title="Tutup panel file" aria-label="Tutup panel file" onClick={onClose}>
              <CloseGlyph />
            </button>
          )}
        </div>

        <input
          style={S.filter}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter nama file…"
          aria-label="Filter nama file"
          spellCheck={false}
        />

        <div style={S.tree}>
          {error && <div style={S.error}>{error}</div>}
          {!error && rows.length === 0 && <div style={S.hint}>Folder kosong.</div>}
          {rows.map((row) => (
            <button
              key={row.path}
              type="button"
              style={{ ...S.row, paddingLeft: `${8 + row.depth * 12}px`, ...(file?.path === row.path ? S.rowActive : null) }}
              title={row.path}
              onClick={() => (row.type === 'dir' ? toggleDir(row.path) : openFile(row.path))}
            >
              <span style={S.glyph}>{row.type === 'dir' ? <Chevron open={row.open} /> : <FileGlyph />}</span>
              <span style={S.name}>{row.name}</span>
            </button>
          ))}
        </div>

        <div style={S.viewer}>
          {file ? (
            <>
              <div style={S.viewerHead}>
                <span style={S.viewerPath} title={file.path}>{file.path}</span>
                {file.truncated && <span style={S.chip}>dipotong</span>}
                {linesLabel && <span style={S.chip}>{linesLabel}</span>}
                {sizeLabel && <span style={S.chip}>{sizeLabel}</span>}
                <button
                  type="button"
                  style={{ ...S.actionBtn, opacity: file.isBinary ? 0.5 : 1 }}
                  title="Sisipkan @path ke kotak chat"
                  aria-label="@ Mention"
                  disabled={file.isBinary}
                  onClick={() => onMention?.(file.path)}
                >
                  @ Mention
                </button>
                <button
                  type="button"
                  style={S.actionBtn}
                  title="Salin isi file"
                  aria-label={copied ? 'Tersalin' : 'Salin isi file'}
                  disabled={file.isBinary}
                  onClick={copyFile}
                >
                  {copied ? 'Tersalin' : 'Salin'}
                </button>
              </div>

              {file.isBinary ? (
                <div style={S.hint}>File biner ({sizeLabel || '—'}) — isinya tidak ditampilkan.</div>
              ) : file.content === '' ? (
                <div style={S.hint}>File kosong.</div>
              ) : (
                <div style={S.code}>
                  <SyntaxHighlighter
                    language={languageForPath(file.path)}
                    style={vscDarkPlus}
                    showLineNumbers
                    wrapLongLines={false}
                    customStyle={{ margin: 0, padding: '10px 12px 14px 0', background: 'transparent', fontSize: '11.5px' }}
                    lineNumberStyle={{ color: '#52525b', minWidth: '2.6em', paddingRight: '10px' }}
                  >
                    {file.content}
                  </SyntaxHighlighter>
                </div>
              )}
            </>
          ) : (
            <div style={S.hint}>{openLoading ? 'Memuat…' : 'Pilih file di pohon untuk melihat isinya.'}</div>
          )}
        </div>
      </div>
    </aside>
  );
}
