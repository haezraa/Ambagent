import mysql from 'mysql2/promise';
import { defaultProjectRoot } from '../config/projectRoot.js';

let pool = null;

export function getPool() {
  if (pool) return pool;
  pool = mysql.createPool({
    host    : process.env.DB_HOST     || 'localhost',
    port    : parseInt(process.env.DB_PORT || '3306', 10),
    user    : process.env.DB_USER     || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME     || 'ambagent',
    waitForConnections: true,
    connectionLimit   : 10,
    queueLimit        : 0,
  });
  return pool;
}

export async function initDb() {
  const db = getPool();

  await db.execute(`
    CREATE TABLE IF NOT EXISTS sessions (
      id         CHAR(36)     NOT NULL PRIMARY KEY,
      title      VARCHAR(255) NOT NULL DEFAULT 'New Chat',
      created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  // ── Migration: sessions.project_path ───────────────────────────────────────
  // Additive only — existing sessions keep their data and get the default path.
  const [cols] = await db.execute(`
    SELECT COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'sessions'
       AND COLUMN_NAME  = 'project_path'
  `);

  if (cols.length === 0) {
    await db.execute(`
      ALTER TABLE sessions
        ADD COLUMN project_path VARCHAR(512) NULL AFTER title
    `);
    console.log('[DB] Migration applied: sessions.project_path added.');
  }

  // Backfill sessions that predate the column (or were created without it).
  const fallbackRoot = defaultProjectRoot();
  const [backfill] = await db.execute(
    `UPDATE sessions
        SET project_path = ?
      WHERE project_path IS NULL OR project_path = ''`,
    [fallbackRoot]
  );
  if (backfill.affectedRows > 0) {
    console.log(`[DB] Backfilled project_path for ${backfill.affectedRows} session(s) → ${fallbackRoot}`);
  }

  // ── Migration: sessions.is_pinned ──────────────────────────────────────────
  const [pinCols] = await db.execute(`
    SELECT COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'sessions'
       AND COLUMN_NAME  = 'is_pinned'
  `);

  if (pinCols.length === 0) {
    await db.execute(`
      ALTER TABLE sessions
        ADD COLUMN is_pinned BOOLEAN NOT NULL DEFAULT FALSE AFTER project_path
    `);
    console.log('[DB] Migration applied: sessions.is_pinned added.');
  }

  // Drop and recreate messages table to add raw_message column cleanly.
  // All old data (without full tool context) is unusable anyway.
  await db.execute(`DROP TABLE IF EXISTS messages`);

  await db.execute(`
    CREATE TABLE messages (
      id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      session_id  CHAR(36)        NOT NULL,
      role        ENUM('user','assistant','tool','system') NOT NULL,
      content     LONGTEXT        NULL,
      raw_message JSON            NOT NULL,
      created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_messages_session
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  console.log('[DB] Schema ready (messages table recreated with raw_message column).');
}
