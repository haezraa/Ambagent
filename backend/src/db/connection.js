import mysql from 'mysql2/promise';

// Singleton connection pool — created once and reused across all requests.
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

/** Run the schema migration — called once at server startup. */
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

  await db.execute(`
    CREATE TABLE IF NOT EXISTS messages (
      id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      session_id CHAR(36)        NOT NULL,
      role       ENUM('user','assistant','tool','system') NOT NULL,
      content    LONGTEXT        NOT NULL,
      created_at DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_messages_session
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  console.log('[DB] Schema ready.');
}
