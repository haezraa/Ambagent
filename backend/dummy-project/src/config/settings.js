// checked by ambagent
/**
 * dummy-project/src/config/settings.js
 * -------------------------------------
 * Application-wide settings and feature flags.
 * This file EXISTS (unlike database.js which is intentionally missing).
 *
 * In a real app these would likely come from environment variables or a
 * secrets manager, but are hardcoded here for demo clarity.
 */

export const settings = {
  /** Human-readable application version shown in /health response. */
  version: '1.2.0',

  /** HTTP port the Express server binds to. */
  port: parseInt(process.env.PORT || '3000', 10),

  /**
   * Whether to include stack traces in error responses.
   * NEVER enable in production — stack traces expose internal paths.
   */
  showStack: process.env.NODE_ENV !== 'production',

  /**
   * Maximum number of records the /api/process endpoint will handle
   * in a single request. Requests exceeding this are rejected with 400.
   */
  maxBatchSize: 100,

  /**
   * Default pagination page size used by paginate() in utils.js.
   */
  defaultPageSize: 20,

  /**
   * Allowed CORS origins. In production, replace the wildcard with your
   * actual frontend domain.
   */
  corsOrigins: process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',')
    : ['http://localhost:3000', 'http://localhost:5173'],

  /**
   * Logging level. One of: 'debug' | 'info' | 'warn' | 'error'
   */
  logLevel: process.env.LOG_LEVEL || 'info',
};
