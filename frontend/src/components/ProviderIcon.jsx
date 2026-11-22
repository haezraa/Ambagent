import React, { useState } from 'react';

/**
 * Provider logo slot backed by asset files in `frontend/public/logos/`.
 * Drop `<providerId>.svg` (or .png / .webp) there and it shows up automatically;
 * until then a tidy dashed placeholder keeps the layout aligned. SSR-safe:
 * without a browser it always renders the placeholder (no fetch, no mismatch).
 */

export const LOGO_EXTS = ['svg', 'png', 'webp'];
export const logoSrc = (id, idx) => `/logos/${id}.${LOGO_EXTS[idx]}`;

const slotStyle = (size) => ({
  width: size,
  height: size,
  borderRadius: 6,
  background: 'rgba(255, 255, 255, 0.03)',
  border: '1px dashed rgba(255, 255, 255, 0.16)',
  flexShrink: 0,
});

const imgStyle = (size) => ({
  width: size,
  height: size,
  objectFit: 'contain',
  borderRadius: 4,
  flexShrink: 0,
});

// `initialIdx` is a test seam: it lets selftests render each fallback stage.
export default function ProviderIcon({ providerId, size = 20, initialIdx = 0 }) {
  const id = String(providerId || 'custom').toLowerCase();
  const [state, setState] = useState({ id, idx: initialIdx });
  // Provider switched while mounted (e.g. after saving settings): retry from svg.
  if (state.id !== id) setState({ id, idx: 0 });
  const idx = state.id === id ? state.idx : 0;

  if (typeof window === 'undefined' || idx >= LOGO_EXTS.length) {
    return <div aria-hidden="true" style={slotStyle(size)} />;
  }
  return (
    <img
      src={logoSrc(id, idx)}
      alt=""
      aria-hidden="true"
      onError={() => setState((s) => ({ id, idx: s.idx + 1 }))}
      style={imgStyle(size)}
    />
  );
}
