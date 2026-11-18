# Ambagent — Idea & Arsitektur

AI Coding Assistant berbasis **WebUI** yang mengeksekusi tugas langsung via tool-calling (bukan sekadar memberi saran kode).

**Stack:** React 18 + Vite (frontend) · Node.js/Express 4 ESM (backend) · MySQL (`mysql2/promise`) untuk session memory · Local/Remote LLM (Ollama, OpenAI-compatible, custom provider).

---

## 1. Struktur

```
backend/
  src/
    index.js              — bootstrap Express, mount 4 router di /api, static /uploads
    config/
      projectRoot.js      — defaultProjectRoot(), resolveExistingDirectory(), canonicalPath()
      llmConfig.js        — getActiveConfig(); baca/tulis backend/data/llm-settings.json
      uploads.js          — UPLOADS_DIR, sanitizeImages(), resolusi /uploads/<file> anti-traversal
    db/
      connection.js       — pool MySQL + initDb() migrasi aditif
      queries.js          — sessions & messages CRUD, searchSessions(), getUiHistory()
    routes/
      chat.js             — /sessions, /chat (SSE), /approval
      workspace.js        — /fs/browse, /fs/files, PATCH /sessions/:id/workspace
      settings.js         — /settings/llm, /settings/llm/test, /settings/llm/models
      upload.js           — POST /upload (multer → disk)
    agent/
      agentLoop.js        — loop plan → tool call → approval → observasi
      llmClient.js        — callLLM({ messages, tools, provider, model, signal })
      systemPrompt.js     — prompt "ACTIVE EXECUTOR" + aturan file mention
    tools/                — registry.js + 7 tool (read, search, list, write, edit, delete, terminal)
    guardrails/enforcer.js— whitelist tool + klasifikasi butuh approval
    utils/diff.js         — unified diff untuk ApprovalDialog / InlineDiffCard
  scripts/                — 4 self-test .mjs (fs-files, mention, abort, agent-abort)
  dummy-project/          — workspace fixture untuk uji tool & guardrails
  data/  uploads/         — runtime, tidak di-commit

frontend/src/
  App.jsx                 — layout, state sidebar collapse, orkestrasi session
  components/             — Sidebar, SearchModal, ChatWindow, InputBox, MessageBubble,
                            ApprovalDialog, InlineDiffCard, ToolCallTrace, WorkspaceModal, ModelModal
  hooks/                  — useSessions.js (CRUD + search + pin + auto-title), useChat.js (SSE stream)
  utils/                  — mention.js (deteksi caret `@`), vision.js
  index.css               — design token
```

---

## 2. Database — migrasi non-destruktif

`initDb()` hanya operasi **aditif**, idempoten, dijalankan tiap start. **Tidak ada `DROP TABLE`** — riwayat chat aman saat restart.

| Tabel | Kolom | Catatan |
|---|---|---|
| `sessions` | `id` CHAR(36) PK, `title`, `project_path`, `is_pinned`, `created_at`, `updated_at` | `project_path` & `is_pinned` ditambah via `INFORMATION_SCHEMA` check + backfill |
| `messages` | `id` BIGINT PK, `session_id` FK→sessions CASCADE, `role` ENUM(user/assistant/tool/system), `content` LONGTEXT, `raw_message` JSON, `created_at` | `raw_message` menyimpan tool_calls/diffs/images; migrasi legacy mengisinya dari `content` |

`getUiHistory()` merakit ulang bubble UI dari `raw_message` (gabung tool_calls + diffs ke bubble assistant berikutnya, buang step antara tanpa teks).

---

## 3. API

| Method | Path | Fungsi |
|---|---|---|
| GET | `/api/sessions?q=` | list; `q` → full-text-ish (LIKE escape) atas judul + isi pesan |
| POST | `/api/sessions` | buat session |
| PATCH | `/api/sessions/:id` | rename / pin |
| DELETE | `/api/sessions/:id` | hapus + cascade |
| GET | `/api/sessions/:id/messages` | riwayat UI |
| POST | `/api/chat` | SSE stream agent loop |
| POST | `/api/approval` | jawab approval `{ requestId, approved }` |
| GET | `/api/fs/browse?path=` | folder browser (validasi server-side) |
| GET | `/api/fs/files?sessionId=&q=` | daftar file rekursif untuk picker `@` |
| PATCH | `/api/sessions/:id/workspace` | set folder proyek session |
| GET/POST | `/api/settings/llm` | baca/tulis konfigurasi provider |
| POST | `/api/settings/llm/test` · GET `/api/settings/llm/models` | tes koneksi · list model |
| POST | `/api/upload` | upload gambar chat |

**SSE events:** `token` · `tool_call` · `tool_result` · `approval_required` · `session_created` · `session_renamed` · `workspace_warning` · `error`.

---

## 4. Fitur

### Tools & Guardrails
`list_directory`, `read_file`, `search_files`, `write_file`, `edit_file`, `delete_file`, `run_terminal`.
Read-only jalan otomatis. Write/edit/delete/terminal → **Human Approval Dialog** (diff viewer untuk edit/write, peringatan perintah berbahaya). Path dikunci ke `project_path` session.

### Auto-title & pencarian riwayat
- Pesan pertama sebuah session mengganti judul `"New Chat"` → 45 karakter awal pesan (hanya jika masih default), dikirim ke klien lewat `session_renamed`.
- `GET /api/sessions?q=` mencari judul + isi pesan.
- `SearchModal` dibuka via `Ctrl+K` atau ikon kaca pembesar di kanan logo sidebar.

### File mention (`@`)
- Ketik `@` di `InputBox` → popover autocomplete di atas input. Hint dikirim ke prompt sistem (`@path/to/file`).
- `GET /api/fs/files`: walk rekursif, abaikan `node_modules`, `.git`, `dist`, `build`, `.next`, `uploads`, `__pycache__`; batas `MAX_FILES 250`, `MAX_MATCHES 1000`, `MAX_SCANNED 20000`.
- `utils/mention.js` hanya memicu mention bila `@` di awal teks / setelah whitespace (bukan email).

### Stop generation
Tombol stop bulat putih selama streaming. `AbortController` di `useChat` → `fetch` di-abort → `req.on('close')` di `/chat` → `signal` diteruskan `agentLoop` → `llmClient` membatalkan request LLM (bridge `AbortController` internal + timeout). Tidak menyimpan pesan parsial sebagai error.

### Sidebar & visual
- Tombol collapse/expand di samping search; wrapper beranimasi width, `aside` `display:flex` agar full-height (`#0e0e10`).
- Skeleton loading (`isLoadingHistory` + `historyReqRef` mencegah race) — welcome screen tidak berkedip saat pindah session.
- Token warna: `--success` `#3fb950`; primary navy `#14123d`, cream `#f4ede0`, coral `#ff6b5b`.
- `ApprovalDialog` menerima `args` asli tool (bukan hasil normalisasi) agar diff & perintah tampil akurat.
- Ikon: SVG inline saja (thesvg.org).

---

## 5. Regression tests

`cd backend && node scripts/<file>.mjs`

| Skrip | Cakupan |
|---|---|
| `selftest-fs-files.mjs` | walk `/api/fs/files`: filter dir terlarang, batas, shape respons |
| `selftest-mention.mjs` | `findMentionContext()`: batas caret, email, whitespace |
| `selftest-abort.mjs` | route `/chat` menutup stream saat klien abort |
| `selftest-agent-abort.mjs` | `agentLoop`/`llmClient` menghormati `signal` |

---

## 6. Konvensi

- ESM (`"type": "module"`), tanpa framework test.
- `.env` di `backend/` (template: `.env.example`); konfigurasi LLM runtime di `backend/data/llm-settings.json` — keduanya tidak di-commit.
- Upload gambar ke `backend/uploads/` (disk, bukan DB), disajikan static `/uploads`.