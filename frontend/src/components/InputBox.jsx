import React, { useState, useRef, useCallback, useEffect } from 'react';
import { supportsVision } from '../utils/vision.js';

const MIN_ROWS = 1;
const MAX_ROWS = 8;
const LH = 22;
const VP = 16;
const MAX_IMAGES = 4;
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

// ── Icons (raw SVG, thesvg.org style) ────────────────────────────────────────
const IconArrowUp = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>
  </svg>
);
const IconSpinner = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" style={{ animation: 'spin 0.9s linear infinite' }}>
    <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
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
  controls: { display: 'flex', alignItems: 'center', gap: '8px' },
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
};

export default function InputBox({
  onSend, isLoading, activeProvider, activeModel, modelLabel, onOpenModelSettings,
}) {
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [images, setImages] = useState([]);       // [{ url, filename, mimeType }]
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState(null);
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);

  const adjustHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, LH * MAX_ROWS + VP / 2)}px`;
  }, []);

  useEffect(() => { adjustHeight(); }, [value, adjustHeight]);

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
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
  }, [value, images, isLoading, uploading, onSend]);

  const handleKeyDown = useCallback((e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  }, [handleSend]);

  const canSend = (value.trim().length > 0 || images.length > 0) && !isLoading && uploading === 0;
  const visionOk = supportsVision(activeProvider, activeModel);
  const showVisionWarn = images.length > 0 && Boolean(activeModel) && !visionOk;

  return (
    <div style={S.container}>
      <div style={{ ...S.card, ...(focused ? S.cardFocused : {}) }}>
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
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="Pesan Ambagent..."
          disabled={isLoading}
          rows={MIN_ROWS}
          aria-label="Message input"
        />

        {/* Control row: attach left · model settings + send right */}
        <div style={S.controls}>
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
            style={{ ...S.sendBtn, ...(canSend ? {} : S.sendBtnDisabled) }}
            onClick={handleSend}
            disabled={!canSend}
            title={isLoading ? 'Menunggu respons…' : 'Kirim (Enter)'}
            aria-label="Kirim pesan"
            onMouseEnter={(e) => { if (canSend) e.currentTarget.style.opacity = '0.85'; }}
            onMouseLeave={(e) => { e.currentTarget.style.opacity = '1'; }}
            onMouseDown={(e) => { if (canSend) e.currentTarget.style.transform = 'scale(0.92)'; }}
            onMouseUp={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
          >
            {isLoading ? <IconSpinner /> : <IconArrowUp />}
          </button>
        </div>
      </div>
    </div>
  );
}
