import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { chatRouter } from './routes/chat.js';
import { workspaceRouter } from './routes/workspace.js';
import { settingsRouter } from './routes/settings.js';
import { uploadRouter } from './routes/upload.js';
import { initDb } from './db/connection.js';
import { defaultProjectRoot } from './config/projectRoot.js';
import { getActiveConfig } from './config/llmConfig.js';
import { ensureUploadsDir } from './config/uploads.js';
import { cleanupOldSnapshots } from './utils/snapshots.js';

const app  = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());
app.use('/api', chatRouter);
app.use('/api', workspaceRouter);
app.use('/api', settingsRouter);
app.use('/api', uploadRouter);

// Chat images are served back to the browser so history survives a reload.
app.use('/uploads', express.static(ensureUploadsDir(), {
  fallthrough: true,
  maxAge: '7d',
}));

app.get('/health', (_req, res) => {
  const { providerId, model } = getActiveConfig();
  res.json({
    status      : 'ok',
    provider    : providerId,
    model,
    defaultProjectRoot: defaultProjectRoot(),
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

  // Drop expired/surplus 1-click-restore snapshots so the data dir cannot grow forever.
  try {
    const swept = cleanupOldSnapshots();
    if (swept.deletedOld || swept.deletedOverflow) {
      console.log(`[Snapshots] Startup cleanup: ${swept.deletedOld} kedaluwarsa, ${swept.deletedOverflow} kelebihan dihapus (${swept.remaining} tersisa).`);
    }
  } catch (err) {
    console.warn('[Snapshots] Startup cleanup gagal:', err.message);
  }

  app.listen(PORT, () => {
    const { providerId, model } = getActiveConfig();
    console.log('╔══════════════════════════════════════════════╗');
    console.log('║       Ambagent Backend — Started             ║');
    console.log('╠══════════════════════════════════════════════╣');
    console.log(`║  Port        : ${String(PORT).padEnd(29)}║`);
    console.log(`║  Provider    : ${String(providerId).padEnd(29)}║`);
    console.log(`║  Model       : ${String(model).padEnd(29)}║`);
    console.log(`║  Default Root: ${String(defaultProjectRoot()).padEnd(29)}║`);
    console.log(`║  DB          : ${String(process.env.DB_NAME || 'ambagent').padEnd(29)}║`);
    console.log('╚══════════════════════════════════════════════╝');
  });
}

start();
