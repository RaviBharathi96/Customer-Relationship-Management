import pg from 'pg';
import { config } from 'dotenv';
config({ path: ['.env.local', '.env'], quiet: true });

// Keep date-only values date-only; render timestamps consistently in UTC.
pg.types.setTypeParser(1082, value => value);
// Leave timestamptz as Date for the authentication adapter; UI mapping emits ISO strings.
const globalDb = globalThis;
export function pool() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required. Follow PostgreSQL setup in README.md.');
  if (!globalDb.relayPool) {
    globalDb.relayPool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      statement_timeout: 10000,
      application_name: 'relay',
    });
    globalDb.relayPool.on('error', () => console.error('PostgreSQL pool connection error (details redacted)'));
  }
  return globalDb.relayPool;
}
export async function transaction(work, { readOnly = false } = {}) {
  const client = await pool().connect();
  try {
    await client.query(readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    // PostgreSQL constraint errors can include the complete failing row. Never
    // propagate those details into framework logs or rendered error pages.
    if (typeof error.code === 'string' && /^[0-9A-Z]{5}$/.test(error.code)) {
      const safe = new Error('Database operation failed. Check record references and field constraints.');
      safe.code = error.code;
      throw safe;
    }
    throw error;
  } finally { client.release(); }
}
export async function closeDatabase() {
  if (globalDb.relayPool) { await globalDb.relayPool.end(); delete globalDb.relayPool; }
}

// Legacy fixture CLI opt-in ONLY. Never used by HTTP pages, handlers or actions.
export function localWorkspace() {
  if (process.env.RELAY_LOCAL_DEMO !== 'true') {
    throw new Error('Legacy fixture import disabled. RELAY_LOCAL_DEMO=true is only for trusted local CLI use.');
  }
  return 'local-demo';
}
