import React, { useState, useRef, useCallback, useEffect } from 'react';
import { supportsVision } from '../utils/vision.js';

const MIN_ROWS = 1;
const MAX_ROWS = 6;
const LH = 22;
const VP = 16;
const MAX_IMAGES = 4;
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

// SVG icons
const IconSend = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>
  </svg>
);
const IconSpinner = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--coral)" strokeWidth="2.5" strokeLinecap="round" style={{ animation: 'spin 0.9s linear infinite' }}>
    <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
  </svg>
);
const IconImage = ({ size = 17 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
    <circle cx="8.5" cy="8.5" r="1.5"/>
    <polyline points="21 15 16 10 5 21"/>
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
  container: { display: 'flex', flexDirection: 'column', gap: '7px' },
  previews: { display: 'flex', flexWrap: 'wrap', gap: '8px', padding: '0 2px' },
  thumb: {
    position: 'relative', width: '58px', height: '58px', borderRadius: '9px',
    overflow: 'hidden', border: '1px solid var(--border)', background: 'var(--bg-input)',
    flexShrink: 0,
  },
  thumbImg: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
  removeBtn: {
    position: 'absolute', top: '2px', right: '2px', width: '17px', height: '17px',
    borderRadius: '50%', border: 'none', background: 'var(--coral)', color: '#fff',
    display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
    padding: 0, boxShadow: '0 1px 4px rgba(0,0,0,0.4)',
  },
  uploading: {
    width: '58px', height: '58px', borderRadius: '9px', border: '1px dashed var(--border)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--cream-muted)',
    fontSize: '12px', flexShrink: 0,
  },
  visionWarn: {
    display: 'flex', alignItems: 'flex-start', gap: '6px', color: 'var(--coral)',
    fontSize: '11.5px', lineHeight: 1.45, padding: '0 2px',
  },
  error: { color: 'var(--coral)', fontSize: '11.5px', padding: '0 2px' },
  attachBtn: {
    flexShrink: 0, width: '32px', height: '32px', marginBottom: '3px',
    borderRadius: '8px', border: '1px solid transparent', background: 'transparent',
    color: 'var(--cream-muted)', cursor: 'pointer', display: 'flex',
    alignItems: 'center', justifyContent: 'center', transition: 'color 0.15s, background 0.15s',
  },
  inputRow: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: '8px',
    background: 'var(--bg-input)',
    border: '1px solid var(--border)',
    borderRadius: '12px',
    padding: '8px 8px 8px 10px',
    transition: 'border-color 0.2s, box-shadow 0.2s',
  },
  inputRowFocused: {
    borderColor: 'var(--coral)',
    boxShadow: '0 0 0 3px rgba(255,107,91,0.12)',
  },
  textarea: {
    flex: 1,
    background: 'transparent',
    border: 'none',
    outline: 'none',
    resize: 'none',
    color: 'var(--cream)',
    fontFamily: 'inherit',
    fontSize: '14.5px',
    lineHeight: `${LH}px`,
    padding: '4px 0',
    minHeight: `${LH * MIN_ROWS + VP / 2}px`,
    maxHeight: `${LH * MAX_ROWS + VP / 2}px`,
    overflowY: 'auto',
    caretColor: 'var(--coral)',
  },
  sendBtn: {
    flexShrink: 0,
    width: '38px',
    height: '38px',
    borderRadius: '8px',
    border: 'none',
    background: 'var(--coral)',
    color: '#fff',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'opacity 0.15s, background 0.15s, transform 0.1s',
    fontFamily: 'inherit',
  },
  sendBtnDisabled: { background: 'var(--border)', cursor: 'not-allowed', color: 'var(--cream-muted)' },
  hint: { fontSize: '11px', color: 'var(--cream-muted)', textAlign: 'right', paddingRight: '2px', userSelect: 'none' },
};

export default function InputBox({ onSend, isLoading, activeProvider, activeModel }) {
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
      {/* Image previews */}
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
            Gemini 3.5 Flash atau GPT-4o-mini di pengaturan model atas.
          </span>
        </div>
      )}

      {error && <div style={S.error}>{error}</div>}

      <div style={{ ...S.inputRow, ...(focused ? S.inputRowFocused : {}) }}>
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
          onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--coral)'; e.currentTarget.style.background = 'rgba(255,107,91,0.10)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--cream-muted)'; e.currentTarget.style.background = 'transparent'; }}
        >
          <IconImage />
        </button>
        <textarea
          ref={textareaRef}
          style={S.textarea}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="Ketik pesan, tempel error, atau Ctrl+V screenshot... (Enter kirim · Shift+Enter baris baru)"
          disabled={isLoading}
          rows={MIN_ROWS}
          aria-label="Message input"
        />
        <button
          style={{ ...S.sendBtn, ...(canSend ? {} : S.sendBtnDisabled) }}
          onClick={handleSend}
          disabled={!canSend}
          title={isLoading ? 'Menunggu respons…' : 'Kirim (Enter)'}
          onMouseEnter={(e) => { if (canSend) e.currentTarget.style.opacity = '0.85'; }}
          onMouseLeave={(e) => { e.currentTarget.style.opacity = '1'; }}
          onMouseDown={(e) => { if (canSend) e.currentTarget.style.transform = 'scale(0.93)'; }}
          onMouseUp={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
          aria-label="Kirim pesan"
        >
          {isLoading ? <IconSpinner /> : <IconSend />}
        </button>
      </div>
      <div style={S.hint}>
        {isLoading ? 'Agent sedang memproses…' : 'Enter kirim · Shift+Enter baris baru · Ctrl+V lampirkan screenshot'}
      </div>
    </div>
  );
}
