import React, { useState, useRef, useCallback, useEffect } from 'react';
import { supportsVision } from '../utils/vision.js';
import { appendMention, findMentionContext } from '../utils/mention.js';
import { APPROVAL_MODES } from '../utils/approvalMode.js';

const MIN_ROWS = 1;
const MAX_ROWS = 8;
const LH = 22;
const VP = 16;
const MAX_IMAGES = 4;
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MENTION_LIMIT = 8;
const MENTION_DEBOUNCE_MS = 120;

// ── Icons (raw SVG, thesvg.org style) ────────────────────────────────────────
const IconArrowUp = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>
  </svg>
);
const IconPaperclip = ({ size = 17 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>
  </svg>
);
const IconChip = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/>
    <line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/>
    <line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/>
    <line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/>
    <line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/>
  </svg>
);
const IconX = ({ size = 11 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
);
const IconAlert = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
    <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
  </svg>
);

const IconStop = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="6" y="6" width="12" height="12" rx="2"/>
  </svg>
);
const IconFileMention = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
    <polyline points="14 2 14 8 20 8"/>
  </svg>
);
// Shield + check — approval mode badge
const IconShieldCheck = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
    <polyline points="9 12 11.5 14.5 15.5 10"/>
  </svg>
);
const IconCheck = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12"/>
  </svg>
);

const S = {
  container: { display: 'flex', flexDirection: 'column', gap: '7px', width: '100%' },
  card: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    background: 'var(--bg-input)',
    border: '1px solid var(--border)',
    borderRadius: '16px',
    padding: '12px 12px 10px 14px',
    transition: 'border-color 0.2s, box-shadow 0.2s',
    // Anchors the @ mention popover, which is positioned against this card.
    position: 'relative',
  },
  cardFocused: {
    borderColor: 'var(--border-strong)',
    boxShadow: '0 0 0 3px rgba(255,255,255,0.05)',
  },
  previews: { display: 'flex', flexWrap: 'wrap', gap: '8px' },
  thumb: {
    position: 'relative', width: '58px', height: '58px', borderRadius: '9px',
    overflow: 'hidden', border: '1px solid var(--border)', background: 'var(--bg-elevated)',
    flexShrink: 0,
  },
  thumbImg: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
  removeBtn: {
    position: 'absolute', top: '2px', right: '2px', width: '17px', height: '17px',
    borderRadius: '50%', border: 'none', background: 'var(--accent)', color: 'var(--on-accent)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
    padding: 0, boxShadow: '0 1px 4px rgba(0,0,0,0.4)',
  },
  uploading: {
    width: '58px', height: '58px', borderRadius: '9px', border: '1px dashed var(--border-strong)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-dim)',
    fontSize: '12px', flexShrink: 0,
  },
  visionWarn: {
    display: 'flex', alignItems: 'flex-start', gap: '6px', color: 'var(--text-muted)',
    fontSize: '11.5px', lineHeight: 1.45,
  },
  error: { color: 'var(--danger)', fontSize: '11.5px' },
  textarea: {
    width: '100%',
    background: 'transparent',
    border: 'none',
    outline: 'none',
    resize: 'none',
    color: 'var(--text-primary)',
    fontFamily: 'inherit',
    fontSize: '14.5px',
    lineHeight: `${LH}px`,
    padding: '2px 0',
    minHeight: `${LH * MIN_ROWS + VP / 2}px`,
    maxHeight: `${LH * MAX_ROWS + VP / 2}px`,
    overflowY: 'auto',
    caretColor: 'var(--text-primary)',
  },
  controls: { display: 'flex', alignItems: 'center', gap: '8px', position: 'relative' },
  attachBtn: {
    flexShrink: 0, width: '32px', height: '32px',
    borderRadius: '8px', border: '1px solid transparent', background: 'transparent',
    color: 'var(--text-muted)', cursor: 'pointer', display: 'flex',
    alignItems: 'center', justifyContent: 'center', transition: 'color 0.15s, background 0.15s',
  },
  spacer: { flex: 1 },
  modelBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    maxWidth: '260px',
    background: 'rgba(255,255,255,0.05)',
    border: '1px solid var(--border)',
    borderRadius: '999px',
    padding: '5px 11px',
    color: 'var(--text-muted)',
    fontSize: '11.5px',
    fontWeight: 500,
    fontFamily: 'inherit',
    cursor: 'pointer',
    flexShrink: 0,
    transition: 'border-color 0.15s, color 0.15s, background 0.15s',
  },
  modelName: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  sendBtn: {
    flexShrink: 0,
    width: '34px',
    height: '34px',
    borderRadius: '50%',
    border: 'none',
    background: 'var(--accent)',
    color: 'var(--on-accent)',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'opacity 0.15s, transform 0.1s',
    fontFamily: 'inherit',
  },
  sendBtnDisabled: { background: 'rgba(255,255,255,0.14)', color: 'rgba(255,255,255,0.4)', cursor: 'not-allowed' },
  sendBtnStop: { background: '#ffffff', color: '#141416' },
  // ── Approval mode popover ─────────────────────────────────────────────────
  approvalPop: {
    position: 'absolute',
    bottom: 'calc(100% + 8px)',
    right: '0',
    width: '304px',
    zIndex: 70,
    background: '#222225',
    border: '1px solid rgba(255,255,255,0.1)',
    borderRadius: '12px',
    padding: '6px',
    boxShadow: '0 16px 40px rgba(0,0,0,0.6)',
    animation: 'cardSlideIn 0.12s ease-out',
  },
  approvalHeader: {
    padding: '6px 9px 7px',
    fontSize: '10.5px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    color: '#9ca3af',
  },
  approvalItem: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '8px 12px 8px 9px',
    background: 'transparent',
    border: 'none',
    borderRadius: '8px',
    color: '#ffffff',
    fontFamily: 'inherit',
    textAlign: 'left',
    cursor: 'pointer',
  },
  approvalItemActive: { background: 'rgba(255,255,255,0.06)' },
  approvalText: { display: 'flex', flexDirection: 'column', gap: '2px', flex: 1, minWidth: 0 },
  approvalHint: { fontSize: '11px', color: '#9ca3af', lineHeight: 1.35 },
  approvalCheck: { flexShrink: 0, color: '#ffffff', display: 'flex' },
  // ── @ mention popover ──────────────────────────────────────────────────────
  mentionPop: {
    position: 'absolute',
    bottom: 'calc(100% + 8px)',
    left: 0,
    right: 0,
    zIndex: 60,
    background: '#222225',
    border: '1px solid rgba(255,255,255,0.1)',
    borderRadius: '12px',
    padding: '5px',
    boxShadow: '0 16px 40px rgba(0,0,0,0.6)',
    animation: 'cardSlideIn 0.12s ease-out',
    maxHeight: '260px',
    overflowY: 'auto',
  },
  mentionHeader: {
    padding: '5px 9px 6px',
    fontSize: '10.5px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    color: '#71717a',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  },
  mentionItem: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: '9px',
    padding: '7px 9px',
    background: 'transparent',
    border: 'none',
    borderRadius: '7px',
    color: '#f4f4f5',
    fontFamily: 'var(--font-mono)',
    fontSize: '12.5px',
    textAlign: 'left',
    cursor: 'pointer',
  },
  mentionItemActive: { background: 'rgba(255,255,255,0.09)' },
  mentionIcon: { flexShrink: 0, color: '#71717a', display: 'flex' },
  mentionPath: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  mentionEmpty: { padding: '16px 12px', textAlign: 'center', fontSize: '12.5px', color: '#9ca3af' },
};

/**
 * Find the `@token` the caret currently sits in.
 * Returns { start, query } where start is the index of the `@`, or null when
 * the caret is not inside a mention. An `@` counts only at the start of the
 * text or right after whitespace.
 */
/**
 * Chat input card: textarea, image attachments, model picker, the `@` file
 * mention popover, and the send/stop button.
 */
export default function InputBox({
  onSend, onStop, isLoading, activeProvider, activeModel, modelLabel, onOpenModelSettings,
  mentionSource,        // { sessionId, projectPath } — where to look for files
  mentionRequest = null, // { path, at } — the file panel asked for `@path`
  approvalMode = 'manual', onApprovalModeChange,
}) {
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [images, setImages] = useState([]);       // [{ url, filename, mimeType }]
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState(null);
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const mentionListRef = useRef(null);

  // The file panel pressed `@ Mention`: append the path and focus the textarea.
  const requestedMention = mentionRequest?.path;
  const requestedMentionAt = mentionRequest?.at;
  useEffect(() => {
    if (!requestedMention) return;
    setValue((prev) => appendMention(prev, requestedMention));
    textareaRef.current?.focus();
  }, [requestedMention, requestedMentionAt]);

  // ── Approval mode popover ─────────────────────────────────────────────────
  const [approvalOpen, setApprovalOpen] = useState(false);
  const approvalRef = useRef(null);
  const activeApproval = APPROVAL_MODES.find((m) => m.id === approvalMode) || APPROVAL_MODES[0];

  useEffect(() => {
    if (!approvalOpen) return undefined;
    const onDown = (e) => {
      if (!approvalRef.current?.contains(e.target)) setApprovalOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setApprovalOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [approvalOpen]);

  // ── @ mention state ───────────────────────────────────────────────────────
  const [mention, setMention] = useState(null);   // { start, query }
  const [mentionFiles, setMentionFiles] = useState([]);
  const [mentionIndex, setMentionIndex] = useState(0);
  // The query the current `mentionFiles` belong to. Comparing it against the
  // live query gives a loading state on the very first frame the popover opens,
  // before the debounced effect below has had a chance to run.
  const [mentionResolvedQuery, setMentionResolvedQuery] = useState(null);

  const adjustHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, LH * MAX_ROWS + VP / 2)}px`;
  }, []);

  useEffect(() => { adjustHeight(); }, [value, adjustHeight]);

  // ── @ mention: fetch matching workspace files (debounced) ─────────────────
  const mentionOpen = mention !== null;
  const mentionLoading = mentionOpen && mentionResolvedQuery !== mention?.query;

  useEffect(() => {
    if (!mentionOpen) return undefined;

    let cancelled = false;
    const query = mention.query;

    const params = new URLSearchParams();
    if (mentionSource?.sessionId)   params.set('sessionId', mentionSource.sessionId);
    if (mentionSource?.projectPath) params.set('projectPath', mentionSource.projectPath);
    if (query)                     params.set('q', query);

    const timer = setTimeout(async () => {
      try {
        const r = await fetch(`/api/fs/files?${params.toString()}`);
        const data = await r.json();
        if (cancelled) return;
        // Accept either { files: [...] } or a bare array.
        setMentionFiles(Array.isArray(data?.files) ? data.files : Array.isArray(data) ? data : []);
        setMentionIndex(0);
      } catch (_) {
        if (!cancelled) setMentionFiles([]);
      } finally {
        if (!cancelled) setMentionResolvedQuery(query);
      }
    }, MENTION_DEBOUNCE_MS);

    return () => { cancelled = true; clearTimeout(timer); };
  }, [mentionOpen, mention?.query, mentionSource?.sessionId, mentionSource?.projectPath]);

  /** Replace the in-progress `@token` with `@<path>` and close the popover. */
  const insertMention = useCallback((filePath) => {
    const ctx = mention;
    if (!ctx) return;

    const ta = textareaRef.current;
    const caret = ta ? ta.selectionStart : value.length;
    const next = `${value.slice(0, ctx.start)}@${filePath} ${value.slice(caret)}`;

    setValue(next);
    setMention(null);
    setMentionFiles([]);

    // Put the caret right after the inserted mention.
    const pos = ctx.start + filePath.length + 2;
    requestAnimationFrame(() => {
      ta?.focus();
      ta?.setSelectionRange(pos, pos);
    });
  }, [mention, value]);

  // Keep the highlighted mention row visible while arrowing through the list.
  useEffect(() => {
    if (!mentionOpen) return;
    const el = mentionListRef.current?.querySelector('[data-active="true"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [mentionIndex, mentionOpen, mentionFiles]);

  const syncMention = useCallback((text, caret) => {
    setMention(findMentionContext(text, caret));
  }, []);

  const uploadFile = useCallback(async (file) => {
    if (!file) return;
    setError(null);

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError('Format gambar harus PNG, JPEG, atau WEBP.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('Ukuran gambar melebihi 5MB.');
      return;
    }
    if (images.length + uploading >= MAX_IMAGES) {
      setError(`Maksimal ${MAX_IMAGES} gambar per pesan.`);
      return;
    }

    setUploading((n) => n + 1);
    try {
      const form = new FormData();
      form.append('image', file, file.name || 'paste.png');
      const res = await fetch('/api/upload', { method: 'POST', body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Upload gagal (HTTP ${res.status}).`);
      setImages((prev) => [...prev, { url: data.url, filename: data.filename, mimeType: data.mimeType }]);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading((n) => Math.max(0, n - 1));
    }
  }, [images.length, uploading]);

  const handleFileInput = useCallback((e) => {
    const files = Array.from(e.target.files || []);
    files.slice(0, MAX_IMAGES).forEach((file) => uploadFile(file));
    e.target.value = '';
  }, [uploadFile]);

  // Ctrl+V screenshot straight from the clipboard.
  const handlePaste = useCallback((e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const files = items
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter(Boolean);

    if (files.length === 0) return;   // normal text paste
    e.preventDefault();
    files.slice(0, MAX_IMAGES).forEach((file) => uploadFile(file));
  }, [uploadFile]);

  const removeImage = useCallback((url) => {
    setImages((prev) => prev.filter((img) => img.url !== url));
  }, []);

  const handleSend = useCallback(() => {
    const trimmed = value.trim();
    if ((!trimmed && images.length === 0) || isLoading || uploading > 0) return;
    onSend(trimmed, images);
    setValue('');
    setImages([]);
    setError(null);
    setMention(null);
    setMentionFiles([]);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
  }, [value, images, isLoading, uploading, onSend]);

  const handleKeyDown = useCallback((e) => {
    // The @ mention popover owns the arrow/Enter/Tab/Escape keys while open.
    if (mentionOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((i) => (mentionFiles.length ? (i + 1) % mentionFiles.length : 0));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex((i) => (mentionFiles.length ? (i - 1 + mentionFiles.length) % mentionFiles.length : 0));
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        if (mentionFiles[mentionIndex]) {
          e.preventDefault();
          insertMention(mentionFiles[mentionIndex]);
          return;
        }
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMention(null);
        setMentionFiles([]);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  }, [mentionOpen, mentionFiles, mentionIndex, insertMention, handleSend]);

  const handleChange = useCallback((e) => {
    const next = e.target.value;
    setValue(next);
    syncMention(next, e.target.selectionStart);
  }, [syncMention]);

  const canSend = (value.trim().length > 0 || images.length > 0) && !isLoading && uploading === 0;
  const visionOk = supportsVision(activeProvider, activeModel);
  const showVisionWarn = images.length > 0 && Boolean(activeModel) && !visionOk;

  return (
    <div style={S.container}>
      <div style={{ ...S.card, ...(focused ? S.cardFocused : {}) }}>

        {/* @ mention picker */}
        {mentionOpen && (
          <div style={S.mentionPop} ref={mentionListRef}>
            <div style={S.mentionHeader}>
              <IconFileMention size={11} />
              {mentionLoading
                ? 'Memuat file...'
                : mention.query
                  ? `File cocok dengan "${mention.query}"`
                  : 'File di workspace'}
            </div>
            {!mentionLoading && mentionFiles.length === 0 && (
              <div style={S.mentionEmpty}>
                {mention.query ? 'Tidak ada file cocok.' : 'Workspace tidak punya file.'}
              </div>
            )}
            {!mentionLoading && mentionFiles.map((f, i) => (
              <button
                key={f}
                data-active={i === mentionIndex ? 'true' : 'false'}
                style={{ ...S.mentionItem, ...(i === mentionIndex ? S.mentionItemActive : {}) }}
                onMouseEnter={() => setMentionIndex(i)}
                onMouseDown={(e) => { e.preventDefault(); insertMention(f); }}
              >
                <span style={S.mentionIcon}><IconFileMention /></span>
                <span style={S.mentionPath}>{f}</span>
              </button>
            ))}
          </div>
        )}
        {/* Attached images */}
        {(images.length > 0 || uploading > 0) && (
          <div style={S.previews}>
            {images.map((img) => (
              <div key={img.url} style={S.thumb}>
                <img src={img.url} alt="" style={S.thumbImg} />
                <button
                  style={S.removeBtn}
                  onClick={() => removeImage(img.url)}
                  title="Hapus gambar"
                  aria-label="Hapus gambar"
                >
                  <IconX />
                </button>
              </div>
            ))}
            {Array.from({ length: uploading }).map((_, i) => (
              <div key={`up-${i}`} style={S.uploading}>…</div>
            ))}
          </div>
        )}

        {showVisionWarn && (
          <div style={S.visionWarn}>
            <span style={{ display: 'flex', marginTop: '1px' }}><IconAlert /></span>
            <span>
              Model aktif ({activeModel}) mungkin tidak bisa membaca gambar. Pilih model Vision seperti
              Gemini 3.5 Flash atau GPT-4o-mini di pengaturan model.
            </span>
          </div>
        )}

        {error && <div style={S.error}>{error}</div>}

        <textarea
          ref={textareaRef}
          style={S.textarea}
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onFocus={() => setFocused(true)}
          onBlur={() => { setFocused(false); setMention(null); }}
          onClick={(e) => syncMention(e.target.value, e.target.selectionStart)}
          onKeyUp={(e) => {
            // Caret moved without a text change (arrows, Home/End) — re-evaluate.
            if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
              syncMention(e.target.value, e.target.selectionStart);
            }
          }}
          placeholder="Pesan Ambagent... (ketik @ untuk menyebut file)"
          disabled={isLoading}
          rows={MIN_ROWS}
          aria-label="Message input"
        />

        {/* Control row: attach left · model settings + send right */}
        <div style={S.controls}>
          {/* Approval mode popover — anchored above the badge */}
          {approvalOpen && (
            <div style={S.approvalPop} ref={approvalRef} role="menu" aria-label="Approval mode">
              <div style={S.approvalHeader}>Approval mode</div>
              {APPROVAL_MODES.map((mode) => {
                const selected = mode.id === approvalMode;
                return (
                  <button
                    key={mode.id}
                    role="menuitemradio"
                    aria-checked={selected}
                    style={{ ...S.approvalItem, ...(selected ? S.approvalItemActive : {}) }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.06)'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = selected ? 'rgba(255,255,255,0.06)' : 'transparent'; }}
                    onClick={() => { onApprovalModeChange?.(mode.id); setApprovalOpen(false); }}
                  >
                    <span style={S.approvalText}>
                      <span style={{ fontSize: '12.5px', fontWeight: 500 }}>{mode.label}</span>
                      <span style={S.approvalHint}>{mode.hint}</span>
                    </span>
                    {selected && <span style={S.approvalCheck}><IconCheck /></span>}
                  </button>
                );
              })}
            </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            onChange={handleFileInput}
            style={{ display: 'none' }}
          />
          <button
            style={S.attachBtn}
            onClick={() => fileInputRef.current?.click()}
            disabled={isLoading}
            title="Lampirkan gambar (atau Ctrl+V untuk paste screenshot)"
            aria-label="Lampirkan gambar"
            onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--text-primary)'; e.currentTarget.style.background = 'rgba(255,255,255,0.08)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--text-muted)'; e.currentTarget.style.background = 'transparent'; }}
          >
            <IconPaperclip />
          </button>

          <span style={S.spacer} />

          <button
            style={S.modelBtn}
            onClick={onOpenModelSettings}
            title="Ganti provider / model / API key"
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = 'var(--border-strong)';
              e.currentTarget.style.color = 'var(--text-primary)';
              e.currentTarget.style.background = 'rgba(255,255,255,0.09)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = 'var(--border)';
              e.currentTarget.style.color = 'var(--text-muted)';
              e.currentTarget.style.background = 'rgba(255,255,255,0.05)';
            }}
          >
            <IconChip />
            <span style={S.modelName}>{modelLabel || 'Model'}</span>
          </button>

          <button
            style={S.modelBtn}
            onClick={() => setApprovalOpen((v) => !v)}
            title={`Approval mode: ${activeApproval.label}`}
            aria-haspopup="menu"
            aria-expanded={approvalOpen}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = 'var(--border-strong)';
              e.currentTarget.style.color = 'var(--text-primary)';
              e.currentTarget.style.background = 'rgba(255,255,255,0.09)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = 'var(--border)';
              e.currentTarget.style.color = 'var(--text-muted)';
              e.currentTarget.style.background = 'rgba(255,255,255,0.05)';
            }}
          >
            <IconShieldCheck />
            <span style={S.modelName}>{activeApproval.label}</span>
          </button>

          <button
            style={{ ...S.sendBtn, ...(isLoading ? S.sendBtnStop : (canSend ? {} : S.sendBtnDisabled)) }}
            onClick={isLoading ? onStop : handleSend}
            disabled={isLoading ? false : !canSend}
            title={isLoading ? 'Hentikan generasi' : 'Kirim (Enter)'}
            aria-label={isLoading ? 'Hentikan generasi' : 'Kirim pesan'}
            onMouseEnter={(e) => { if (canSend || isLoading) e.currentTarget.style.opacity = '0.85'; }}
            onMouseLeave={(e) => { e.currentTarget.style.opacity = '1'; }}
            onMouseDown={(e) => { e.currentTarget.style.transform = 'scale(0.92)'; }}
            onMouseUp={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
          >
            {isLoading ? <IconStop /> : <IconArrowUp />}
          </button>
        </div>
      </div>
    </div>
  );
}
