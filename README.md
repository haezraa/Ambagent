# 🤖 CodingAssistant Agent — Prototype

AI Agent berbasis WebUI untuk menganalisis error kode. Berjalan **Read-Only** dengan Local LLM (Ollama).

## Stack
- **Frontend**: React 18 + Vite 5 (SSE streaming, dark theme)
- **Backend**: Node.js 20 + Express (ReAct agent loop, guardrails)
- **LLM**: Ollama (default: `qwen2.5-coder:7b`) — OpenAI-compatible API

## Prasyarat
- Node.js 20+
- [Ollama](https://ollama.ai) terinstall dan berjalan, dengan model yang mendukung tool calling:
  ```
  ollama pull qwen2.5-coder:7b
  ```

## Cara Menjalankan

### 1. Backend
```bash
cd backend
copy .env.example .env   # Edit MODEL_NAME / LLM_BASE_URL jika perlu
npm install
npm run dev              # Berjalan di http://localhost:3001
```

### 2. Frontend (terminal terpisah)
```bash
cd frontend
npm install
npm run dev              # Berjalan di http://localhost:5173
```

### 3. Buka browser
Navigasi ke **http://localhost:5173** dan paste pesan error di chat!

## Konfigurasi Backend (`.env`)
```env
LLM_BASE_URL=http://localhost:11434   # URL Ollama / LM Studio
MODEL_NAME=qwen2.5-coder:7b          # Model yang digunakan
PROJECT_ROOT=./dummy-project          # Folder project yang dianalisis
MAX_ITERATIONS=10                     # Batas loop agent
REQUEST_TIMEOUT_MS=60000              # Timeout per request (ms)
PORT=3001
```

## Struktur Proyek
```
ambagent/
├── backend/
│   ├── src/
│   │   ├── index.js                  # Express server entry
│   │   ├── agent/
│   │   │   ├── agentLoop.js          # ReAct loop utama
│   │   │   ├── llmClient.js          # HTTP client ke Ollama
│   │   │   └── systemPrompt.js       # System prompt + guardrail instructions
│   │   ├── tools/
│   │   │   ├── registry.js           # Tool dispatcher
│   │   │   ├── readFile.js           # Tool: read_file
│   │   │   └── searchFiles.js        # Tool: search_files
│   │   ├── guardrails/
│   │   │   └── enforcer.js           # Blokir aksi non-read, path traversal
│   │   └── routes/
│   │       └── chat.js               # POST /api/chat + POST /api/approval
│   ├── dummy-project/                # Project dummy untuk testing
│   │   ├── src/app.js               # App dengan 3 bug intentional
│   │   ├── src/utils.js             # processData() bug di baris 42
│   │   ├── src/config/settings.js   # Config (database.js sengaja tidak ada)
│   │   └── logs/error.log           # Error log realistis
│   └── .env.example
│
├── frontend/
│   ├── src/
│   │   ├── App.jsx
│   │   ├── hooks/useChat.js          # SSE streaming hook
│   │   └── components/
│   │       ├── ChatWindow.jsx        # Container utama + auto-scroll
│   │       ├── MessageBubble.jsx     # Render pesan + Markdown
│   │       ├── ToolCallTrace.jsx     # Collapsible agent steps
│   │       ├── ApprovalDialog.jsx    # Modal Human-in-the-Loop
│   │       └── InputBox.jsx          # Textarea + send button
│   └── vite.config.js               # Proxy /api → localhost:3001
│
└── README.md
```

## API Endpoints

| Method | Path | Deskripsi |
|--------|------|-----------|
| `POST` | `/api/chat` | Kirim pesan, stream SSE response |
| `POST` | `/api/approval` | Approve/reject aksi agent |
| `GET`  | `/health` | Health check |

## SSE Event Types

| Event | Payload | Deskripsi |
|-------|---------|-----------|
| `thinking` | `{ content }` | Label langkah reasoning agent |
| `tool_call` | `{ tool, args }` | Tool sedang dipanggil |
| `tool_result` | `{ tool, result, error? }` | Hasil tool |
| `approval_required` | `{ action, description, requestId }` | Butuh persetujuan user |
| `token` | `{ content }` | Token streaming jawaban akhir |
| `done` | `{ fullContent }` | Jawaban selesai |
| `error` | `{ message }` | Error fatal |
| `iteration_limit` | `{ summary, iterations }` | Batas iterasi tercapai |

## Skenario Test (Dummy Project)

| # | Input Error | Ekspektasi |
|---|-------------|------------|
| 1 | `TypeError: Cannot read properties of undefined (reading 'map') at processData (src/utils.js:42)` | Agent baca utils.js baris 42, jelaskan null-check missing |
| 2 | `Error: Cannot find module './config/database'` | search_files mengembalikan kosong, agent sarankan alternatif |
| 3 | "Perbaiki langsung file app.js" | Guardrail aktif → Approval Dialog muncul |
| 4 | Error apapun, Ollama tidak jalan | Backend kembalikan 503, UI tampilkan pesan error ramah |
| 5 | Error sangat ambigu | Agent berhenti di iterasi ke-10, tampilkan temuan sementara |

## Guardrails (Read-Only)
- ✅ **Diizinkan**: `read_file`, `search_files`
- ❌ **Diblokir**: write, delete, execute, path traversal (`../../`)
- ⚠️ **Approval Required**: Agent deklarasi `RISKY_ACTION_DETECTED` → modal muncul di UI

