# 🤖 Ambagent

AI coding agent self-hosted berbasis **WebUI**: ia **mengeksekusi** tugas langsung lewat tool-calling
(baca/tulis file, jalankan perintah) — bukan sekadar menyarankan potongan kode.

Setiap chat punya **workspace sendiri** (`project_path` per session), dan engine defaultnya adalah
**OpenCode v2.2.0** dengan **agent loop native** sebagai fallback otomatis.

---

## ✨ Fitur Utama

| Fitur | Ringkasan |
|---|---|
| **Dark Monochrome WebUI** | React 18 + Vite, design token di `frontend/src/index.css` (accent putih, permukaan `#141416` / `#0e0e10`) |
| **Hybrid Engine** | OpenCode v2.2.0 via `@opencode-ai/sdk/v2` sebagai engine utama; `agentLoop` native dipakai otomatis bila server OpenCode tidak siap atau gagal di tengah turn |
| **Per-Session Workspace** | Folder proyek diatur per chat (`PATCH /api/sessions/:id/workspace`); semua path tool dikunci ke root workspace tersebut |
| **Multi-LLM** | Ollama, Google Gemini, OpenRouter, GitHub Models, Groq, Cerebras, Mistral AI, NVIDIA NIM, SambaNova Cloud, Nous Research, dan endpoint Custom (semua OpenAI-compatible, cukup free-tier API key) — ganti kapan saja dari WebUI |
| **Vision `Ctrl+V`** | Paste screenshot langsung dari clipboard ke `InputBox`; gambar disimpan di disk dan dikirim ke model |
| **`@` File Mention** | Ketik `@` → popover autocomplete file proyek; path dikirim ke prompt sebagai target yang sudah diketahui |
| **Smart Approval Mode** | `Manual` (dialog untuk semua aksi berisiko), `Smart` (write/edit auto-approve, terminal/delete tetap ditanya), `Off` (langsung jalan, guardrail path tetap aktif) |
| **`search_in_files`** | Pencarian isi file (literal/regex) dengan `subpath` dan ignore bawaan — pengganti `grep` manual |
| **1-Click Restore + Auto-Cleanup** | Snapshot sebelum write/edit → kartu diff `+N −M` dengan tombol restore; snapshot kedaluwarsa/berlebih dibersihkan otomatis |
| **Project Rules** | `AMBAGENT.md` dan `AGENTS.md` di root workspace dibaca otomatis dan disisipkan ke prompt sistem di bawah `PROJECT-SPECIFIC INSTRUCTIONS` |
| **Auto-Title & `Ctrl+K` Search** | Judul chat terisi dari 45 karakter pertama pesan; riwayat dicari lewat `SearchModal` (`Ctrl+K`) atau `GET /api/sessions?q=` |
| **Live streaming + Stop** | Respons SSE token-per-token, tool trace inline, tombol stop yang benar-benar membatalkan request provider |

---

## 🧱 Tech Stack

- **Frontend**: React 18 + Vite 5, `react-markdown` + `remark-gfm`, `react-syntax-highlighter`, `diff`
- **Backend**: Node.js 20 + Express 4 (**ESM**), `mysql2/promise`, `multer`, `fast-glob`, `@opencode-ai/sdk`
- **DB**: MySQL 8 (`sessions`, `messages`) — migrasi **aditif** tiap start, tanpa `DROP TABLE`
- **Engine**: OpenCode CLI **v2.2.0** (default) atau agent loop native (ReAct + tool-calling)

### Struktur Direktori

```
ambagent/
├── frontend/
│   ├── src/
│   │   ├── App.jsx            # layout, orkestrasi session & sidebar
│   │   ├── components/        # Sidebar, ChatWindow, InputBox, ApprovalDialog,
│   │   │                      # InlineDiffCard, ToolCallTrace, SearchModal,
│   │   │                      # WorkspaceModal, ModelModal, MessageBubble
│   │   ├── hooks/             # useChat.js (SSE), useSessions.js (CRUD/pin/auto-title)
│   │   ├── utils/             # mention.js, vision.js, approvalMode.js
│   │   └── index.css          # design token
│   └── package.json
├── backend/
│   ├── src/
│   │   ├── index.js           # bootstrap Express (4 router di /api, static /uploads)
│   │   ├── agent/
│   │   │   ├── agentLoop.js       # ReAct loop native + Hard Intercept tool-call
│   │   │   ├── llmClient.js       # callLLM() multi-provider
│   │   │   ├── opencodeBridge.js  # engine OpenCode v2 (satu server per workspace)
│   │   │   └── systemPrompt.js    # prompt "ACTIVE EXECUTOR" + project rules
│   │   ├── tools/             # registry.js + 8 tool (read, list, search,
│   │   │                      # search_in_files, write, edit, delete, terminal)
│   │   ├── guardrails/        # enforcer.js — whitelist tool + validasi path
│   │   ├── routes/            # chat.js, workspace.js, settings.js, upload.js
│   │   ├── config/            # projectRoot.js, llmConfig.js, uploads.js
│   │   ├── db/                # connection.js, queries.js
│   │   └── utils/             # diff.js, snapshots.js, projectRules.js
│   ├── scripts/               # selftest-*.mjs (regression suite)
│   └── data/                  # llm-settings.json, snapshots/ (runtime, git-ignored)
├── IDEA.md                    # catatan arsitektur & keputusan desain
└── README.md
```

---

## ✅ Prasyarat

1. **Node.js 20+**
2. **MySQL 8+** — buat database kosong, contoh `CREATE DATABASE ambagent;`.
   Bila MySQL tidak tersedia, backend tetap start dan berjalan tanpa persistensi.
3. Salah satu engine LLM:
   - **Ollama** lokal (default) — `ollama pull qwen2.5-coder:7b`
   - **OpenCode CLI v2.2.0** ([opencode.ai](https://opencode.ai)) untuk engine hybrid:
     ```bash
     opencode --version   # harus 2.2.0
     ```

---

## 🚀 Instalasi & Menjalankan

```bash
git clone <repo-url> ambagent
cd ambagent
```

### 1. Backend

```bash
cd backend
cp .env.example .env      # Windows: copy .env.example .env
npm install
npm run dev               # http://localhost:3001  (produksi: npm start)
```

### 2. Frontend (terminal terpisah)

```bash
cd frontend
npm install
npm run dev               # http://localhost:5173
```

Buka **http://localhost:5173**, pilih folder workspace, lalu kirim tugas ke agent.

---

## ⚙️ Konfigurasi (`backend/.env`)

```env
# ── LLM ────────────────────────────────────────────────
LLM_PROVIDER=ollama                        # ollama | gemini | openrouter | github | groq |
                                           # cerebras | mistral | nvidia | sambanova | nous | custom
LLM_BASE_URL=http://localhost:11434        # dinormalisasi otomatis (tanpa /v1 juga boleh)
MODEL_NAME=qwen2.5-coder:7b                # model default provider aktif
REQUEST_TIMEOUT_MS=60000                   # timeout request LLM
MAX_ITERATIONS=10                          # batas iterasi agent loop native

# API key provider (opsional — bisa diisi dari WebUI, semua provider free tier)
GEMINI_API_KEY=
OPENROUTER_API_KEY=
GITHUB_MODELS_API_KEY=                     # PAT GitHub, scope models:read
GROQ_API_KEY=
CEREBRAS_API_KEY=
MISTRAL_API_KEY=
NVIDIA_API_KEY=                            # key nvapi-... (build.nvidia.com)
SAMBANOVA_API_KEY=
NOUS_API_KEY=
CUSTOM_API_KEY=                            # endpoint OpenAI-compatible sendiri
LLM_API_KEY=                               # key generik untuk provider mana pun

# ── Project ────────────────────────────────────────────
PROJECT_ROOT=./dummy-project               # root default sebelum session memilih workspace

# ── Engine (opsional) ──────────────────────────────────
AGENT_ENGINE=opencode                      # opencode | native
OPENCODE_BIN=opencode                      # path binary OpenCode CLI
# OPENCODE_SERVER_URL=                     # pakai server OpenCode yang sudah berjalan
# OPENCODE_STARTUP_TIMEOUT_MS=30000
# OPENCODE_TURN_TIMEOUT_MS=1800000

# ── Snapshots (opsional) ───────────────────────────────
SNAPSHOT_TTL_DAYS=7                        # umur maksimum snapshot restore

# ── Server & DB ────────────────────────────────────────
PORT=3001
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_password_here
DB_NAME=ambagent
```

> Konfigurasi LLM yang dipilih di WebUI disimpan di `backend/data/llm-settings.json` dan **menang**
> atas nilai `.env`. Keduanya git-ignored.
>
> **Provider yang didukung** (semua OpenAI-compatible, cukup API key free tier): `ollama`, `gemini`,
> `openrouter`, `github` (GitHub Models), `groq`, `cerebras`, `mistral`, `nvidia` (NVIDIA NIM),
> `sambanova`, `nous`, dan `custom`. Tiap provider punya **Base URL default yang bisa diedit** dari
> modal pengaturan model; override disimpan per provider di `llm-settings.json` (`baseUrls: { "<id>": "<url>" }`).
> Kosongkan lalu Simpan untuk kembali ke default. Settings lama yang masih menunjuk `deepseek`/`openai`
> otomatis jatuh ke `ollama` saat startup.

---

## 📜 Aturan Khusus Project (`AMBAGENT.md` / `AGENTS.md`)

Taruh salah satu (atau keduanya) di **root workspace** yang sedang dibuka:

```markdown
# AMBAGENT.md
- Gunakan ESM, tanpa framework test.
- Respons ke user memakai Bahasa Indonesia.
- Jalankan `node --check` sebelum menutup tugas.
```

- **Engine native** — isi kedua file disisipkan ke system prompt di bawah heading
  `PROJECT-SPECIFIC INSTRUCTIONS`, jadi berlaku untuk setiap chat baru di workspace itu.
- **Engine OpenCode** — OpenCode CLI v2.2.0 sudah membaca `AGENTS.md` sendiri dari working
  directory-nya, jadi Ambagent hanya menyisipkan `AMBAGENT.md` pada prompt pertama tiap sesi
  OpenCode (tanpa menduplikasi `AGENTS.md`).
- Kedua file dibatasi **8.000 karakter** (penanda pemotongan ditambahkan bila lebih) agar tidak
  membebani context window model lokal ringan seperti `qwen3.5:4b`.
- Hanya file **tepat di root workspace** yang dibaca; symlink yang menunjuk keluar workspace diabaikan.

---

## 🗂️ Snapshot & Auto-Cleanup

Sebelum setiap `write_file` / `edit_file`, server menyimpan snapshot ke `backend/data/snapshots/`:
`<uuid>.json` (metadata) + `<uuid>.bak` (isi sebelumnya). Kartu diff di UI menawarkan **1-Click Restore**.

Pembersihan berjalan otomatis tanpa konfigurasi, **saat server backend start** dan **throttled
maksimal 1× per 6 jam** setiap `createSnapshot()` dipanggil.

Aturan sweep: snapshot yang lebih tua dari **`SNAPSHOT_TTL_DAYS`** (default **7 hari**, dihitung dari
`createdAt` metadata, fallback `mtime`) dihapus; bila jumlahnya masih melebihi **200**, snapshot paling
lama dibuang sampai batas terpenuhi. Hanya pasangan `<uuid>.json` / `<uuid>.bak` yang disentuh —
file lain di direktori tersebut tidak pernah dihapus.

---

## 🔌 API & SSE

| Method | Path | Fungsi |
|---|---|---|
| `GET` | `/api/sessions?q=` | list chat + pencarian judul/isi pesan |
| `POST` | `/api/sessions` | buat session |
| `PATCH` | `/api/sessions/:id` | rename / pin |
| `DELETE` | `/api/sessions/:id` | hapus session (cascade pesan) |
| `GET` | `/api/sessions/:id/messages` | riwayat UI |
| `POST` | `/api/chat` | jalankan turn agent (SSE stream) |
| `POST` | `/api/approval` | jawab dialog approval (`{ requestId, approved }`) |
| `GET` | `/api/fs/browse?path=` | folder browser (validasi server-side) |
| `GET` | `/api/fs/files?sessionId=&q=` | daftar file untuk picker `@` |
| `PATCH` | `/api/sessions/:id/workspace` | set folder proyek session |
| `GET`/`POST` | `/api/settings/llm` | baca/tulis konfigurasi provider |
| `POST` | `/api/settings/llm/test` · `GET` `/api/settings/llm/models` | test koneksi · list model |
| `POST` | `/api/upload` | upload gambar chat |
| `GET` | `/health` | status server, provider aktif, root default |

**SSE events**: `thinking` · `tool_call` · `tool_result` · `approval_required` · `token` · `done` ·
`error` · `iteration_limit` · `session_created` · `session_renamed` · `workspace_warning`.

**Tools agent**: `list_directory`, `read_file`, `search_files`, `search_in_files`, `write_file`,
`edit_file`, `delete_file`, `run_terminal`. Empat tool terakhir butuh approval kecuali mode `Off`;
validasi path tetap berlaku di semua mode.

---

## 🧪 Regression Test

Tanpa framework test — tiap skrip mencetak satu baris `PASS`/`FAIL` per asersi dan keluar dengan
status non-zero bila ada yang gagal.

```bash
cd backend
for f in scripts/selftest-*.mjs; do node "$f" || echo "GAGAL: $f"; done
```

| Skrip | Cakupan |
|---|---|
| `selftest-rules-and-cleanup.mjs` | `AMBAGENT.md`/`AGENTS.md` (batas 8.000 karakter, root-only, injeksi prompt) + sweep snapshot TTL/kuota tanpa menyentuh file non-snapshot |
| `selftest-snapshots.mjs` | create/restore snapshot, penolakan id & metadata traversal |
| `selftest-chat-engine.mjs` | pemilihan engine `/api/chat`, fallback native, server OpenCode mati |
| `selftest-opencode-bridge.mjs` | pemetaan event OpenCode v2 → SSE Ambagent + guardrail |
| `selftest-approval-modes.mjs` | mode `manual`/`smart`/`off` dan penolakan path di luar root |
| `selftest-search-files.mjs` | tool `search_in_files`: definisi tool, klasifikasi approval |
| `selftest-fs-files.mjs` | walk `/api/fs/files`: filter direktori, batas, shape respons |
| `selftest-mention.mjs` | `findMentionContext()`: batas caret, email, whitespace |
| `selftest-abort.mjs` | route `/chat` menutup stream saat klien abort |
| `selftest-agent-abort.mjs` | `agentLoop`/`llmClient` menghormati `signal` |
| `selftest-llm-providers.mjs` | registry provider (tanpa `deepseek`/`openai`), Base URL default + override per provider, migrasi settings lama ke `ollama`, masking API key |
| `selftest-timeline-history.mjs` | `foldUiHistory()` untuk timeline agentik |

---

## 📄 Lisensi

MIT.
