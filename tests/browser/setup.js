import { migrate } from '../../scripts/migrate.js';
import { pool, closeDatabase } from '../../lib/db.js';
export default async function setup() {
  const original=process.env.DATABASE_URL;
  process.env.DATABASE_URL=process.env.TEST_DATABASE_URL;
  try {
    await migrate();
    // The validated disposable test DB only; start each run with a fresh rate window.
    await pool().query('TRUNCATE auth_rate_limits');
  } finally { await closeDatabase(); process.env.DATABASE_URL=original; }
}
