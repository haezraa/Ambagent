/**
 * dummy-project/src/app.js
 * ------------------------
 * Main application entry point for the DummyApp Express server.
 *
 * This file sets up the HTTP server, wires up middleware, and defines
 * route handlers that delegate to utility functions.
 *
 * KNOWN BUGS (for demo purposes):
 *   1. Line ~38: `processData` is called without checking whether `req.body.items`
 *      is actually defined — causes "Cannot read properties of undefined" when
 *      the request body is empty.
 *   2. Line ~52: `db` is used as if it were a configured database connection,
 *      but `./config/database` does not exist — causes "Cannot find module" at
 *      startup.
 *   3. Line ~61: The error handler references `err.statusCodes` (plural) instead
 *      of `err.statusCode` (singular) — always resolves to `undefined`, so
 *      every error returns HTTP 500 even when it should be 400/404.
 */

import express   from 'express';
import { processData, formatResponse } from './utils.js';

// BUG 2: This module does not exist — the server will crash on startup
// with "Error: Cannot find module './config/database'".
import { db } from './config/database.js';

import { settings } from './config/settings.js';

const app = express();

app.use(express.json());

// ── Health check ─────────────────────────────────────────────────────────────

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', version: settings.version });
});

// ── POST /api/process ─────────────────────────────────────────────────────────
// Accepts a JSON body of { items: [...] } and returns processed results.

app.post('/api/process', (req, res) => {
  // BUG 1: `req.body.items` may be undefined when the client sends an
  // empty body or forgets to set Content-Type: application/json.
  // `processData` will call `.map()` on undefined → TypeError at runtime.
  const results = processData(req.body.items);

  res.json(formatResponse(results));
});

// ── GET /api/users/:id ────────────────────────────────────────────────────────
// Fetches a single user record from the database by ID.

app.get('/api/users/:id', async (req, res) => {
  const userId = parseInt(req.params.id, 10);

  if (isNaN(userId)) {
    return res.status(400).json({ error: 'userId must be an integer.' });
  }

  try {
    // BUG 2 (runtime): `db` is undefined because the import above fails.
    // Even if the import were fixed, `db.query` is not guaranteed to exist.
    const user = await db.query('SELECT * FROM users WHERE id = ?', [userId]);

    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    res.json(user);
  } catch (err) {
    // Forward to the global error handler.
    res.status(500).json({ error: err.message });
  }
});

// ── Global error handler ──────────────────────────────────────────────────────

app.use((err, _req, res, _next) => {
  console.error('[AppError]', err.stack);

  // BUG 3: `err.statusCodes` (plural) is always undefined.
  // This means the condition is never truthy and we always fall back to 500,
  // even for validation errors that should return 400.
  const code = err.statusCodes || 500;

  res.status(code).json({
    error  : err.message || 'Internal Server Error',
    stack  : settings.showStack ? err.stack : undefined,
  });
});

// ── Start server ──────────────────────────────────────────────────────────────

const PORT = settings.port || 3000;
app.listen(PORT, () => {
  console.log(`DummyApp listening on port ${PORT}`);
});

export default app;
