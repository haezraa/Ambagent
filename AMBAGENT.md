# AMBAGENT.md — Aturan Project

## Konteks

Ambagent: agen coding lokal. `backend/` (Node/Express, engine OpenCode + native fallback,
guardrails, tools) dan `frontend/` (React 18 + Vite, UI Dark Monochrome). Data runtime di
`backend/data/` (settings LLM, snapshot, SQLite).

## Aturan untuk Agent

- Jawab dalam Bahasa Indonesia.
- Jangan mengubah file di luar folder yang diminta.
- Jangan pernah `git commit` / `git push` kecuali diminta eksplisit.
- Jangan menyalakan dev server (`npm run dev`, `vite`, `node src/index.js`) saat verifikasi —
  cukup `node --check`, `node scripts/selftest-*.mjs`, dan `npm run build`.
- Jangan pernah mencetak nilai kredensial (`backend/.env`, `backend/data/llm-settings.json`) —
  tulis `[REDACTED]`.
- Jalankan tes setelah mengubah kode.

## Konvensi Frontend

- **Dropdown: wajib pakai `CustomSelect`.** Semua pemilihan opsi memakai
  `frontend/src/components/CustomSelect.jsx`; untuk katalog model LLM (ratusan id) pakai
  `frontend/src/components/ModelSelect.jsx` yang dibangun di atas token yang sama
  (`SELECT_STYLES`, `SelectTrigger`, `SelectSearchField`, `SelectOptionRow`, `usePanelPlacement`).
  Tag `<select>` native **dilarang** di `frontend/src/components/` — `selftest-settings-modal.mjs`
  menggagalkan build bila menemukannya.
- Gaya visual Dark Monochrome lewat token `var(--bg-primary)`, `var(--bg-card)`, `var(--border)`,
  `var(--border-strong)`, `var(--text-primary)`, `var(--text-muted)`, `var(--accent)` — bukan warna
  hardcode baru, dan bukan CSS class baru bila inline style sudah jadi pola file itu.
- Komponen harus SSR-safe (`react-dom/server`): jangan sentuh `window`/`document` saat render,
  taruh di `useEffect`. Untuk menguji state internal, sediakan seam prop `initial*`
  (mis. `initialOpen`, `initialQuery`, `initialIdx`).
- Setiap komponen baru butuh assertion di `frontend/scripts/selftest-*.mjs`.

## Catatan

- Aturan ini dibaca otomatis oleh `backend/src/utils/projectRules.js` dan disuntikkan ke system
  prompt sesi baru (maks. 8000 karakter).
