/**
 * src/index.js
 * -----------
 * Entry point for the Ambagent backend Express server.
 * Loads environment variables, wires up middleware, mounts routes,
 * and starts listening on the configured port.
 */

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { chatRouter } from './routes/chat.js';

const app  = express();
const PORT = process.env.PORT || 3001;

// ── Middleware ──────────────────────────────────────────────────────────────

// Allow all origins so the React dev server (default :5173) can reach us.
// In production you would restrict this to your actual frontend origin.
app.use(cors());

// Parse JSON request bodies (used by POST /api/chat and POST /api/approval).
app.use(express.json());

// ── Routes ──────────────────────────────────────────────────────────────────

app.use('/api', chatRouter);

// Simple health-check endpoint useful for Docker / load-balancer probes.
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    llmBaseUrl: process.env.LLM_BASE_URL,
    model: process.env.MODEL_NAME,
    projectRoot: process.env.PROJECT_ROOT,
  });
});

// ── Global error handler ────────────────────────────────────────────────────

// Catches any errors that slip through route handlers.
app.use((err, _req, res, _next) => {
  console.error('[Global Error Handler]', err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

// ── Start ───────────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log('╔══════════════════════════════════════════════╗');
  console.log('║       Ambagent Backend — Started             ║');
  console.log('╠══════════════════════════════════════════════╣');
  console.log(`║  Port        : ${String(PORT).padEnd(29)}║`);
  console.log(`║  LLM URL     : ${String(process.env.LLM_BASE_URL || 'http://localhost:11434').padEnd(29)}║`);
  console.log(`║  Model       : ${String(process.env.MODEL_NAME || 'qwen2.5-coder:7b').padEnd(29)}║`);
  console.log(`║  Project Root: ${String(process.env.PROJECT_ROOT || './dummy-project').padEnd(29)}║`);
  console.log('╚══════════════════════════════════════════════╝');
});
