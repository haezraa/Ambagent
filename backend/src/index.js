import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { chatRouter } from './routes/chat.js';
import { initDb } from './db/connection.js';

const app  = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());
app.use('/api', chatRouter);

app.get('/health', (_req, res) => {
  res.json({
    status      : 'ok',
    llmBaseUrl  : process.env.LLM_BASE_URL,
    model       : process.env.MODEL_NAME,
    projectRoot : process.env.PROJECT_ROOT,
    db          : process.env.DB_NAME || 'ambagent',
  });
});

app.use((err, _req, res, _next) => {
  console.error('[Global Error Handler]', err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

async function start() {
  // Initialize DB schema before accepting requests.
  // If MySQL is not configured the server still starts (DB calls will fail gracefully).
  try {
    await initDb();
  } catch (err) {
    console.warn('[DB] Could not connect to MySQL — continuing without persistence.');
    console.warn('[DB]', err.message);
  }

  app.listen(PORT, () => {
    console.log('╔══════════════════════════════════════════════╗');
    console.log('║       Ambagent Backend — Started             ║');
    console.log('╠══════════════════════════════════════════════╣');
    console.log(`║  Port        : ${String(PORT).padEnd(29)}║`);
    console.log(`║  LLM URL     : ${String(process.env.LLM_BASE_URL || 'http://localhost:11434').padEnd(29)}║`);
    console.log(`║  Model       : ${String(process.env.MODEL_NAME || 'qwen2.5-coder:7b').padEnd(29)}║`);
    console.log(`║  Project Root: ${String(process.env.PROJECT_ROOT || './dummy-project').padEnd(29)}║`);
    console.log(`║  DB          : ${String(process.env.DB_NAME || 'ambagent').padEnd(29)}║`);
    console.log('╚══════════════════════════════════════════════╝');
  });
}

start();
