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
      lock_timeout: 5000,
      idle_in_transaction_session_timeout: 15000,
      application_name: 'relay',
    });
    globalDb.relayPool.on('connect',client=>client.on('error',()=>console.error('PostgreSQL client connection error (details redacted)')));
    globalDb.relayPool.on('error', () => console.error('PostgreSQL pool connection error (details redacted)'));
  }
  return globalDb.relayPool;
}
export async function transaction(work, { readOnly = false } = {}) {
  const client = await pool().connect();
  let discard=false;
  try {
    await client.query(readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {await client.query('ROLLBACK');} catch {discard=true;}
    // PostgreSQL constraint errors can include the complete failing row. Never
    // propagate those details into framework logs or rendered error pages.
    if (typeof error.code === 'string' && /^[0-9A-Z]{5}$/.test(error.code)) {
      const safe = new Error('Database operation failed. Check record references and field constraints.');
      safe.code = error.code;
      throw safe;
    }
    throw error;
  } finally { client.release(discard?new Error('Discarding an unusable database connection.'):undefined); }
}
export async function setDatabaseIdentity(client,userId,workspaceId='') {
  // SET LOCAL is transaction-scoped: pooled connections cannot leak tenant state.
  await client.query("SELECT set_config('kinlo.user_id',$1,true),set_config('kinlo.workspace_id',$2,true)",[userId,workspaceId]);
}
export function authPool() {
  if(!globalDb.kinloAuthPool) {
    const url=process.env.AUTH_DATABASE_URL;
    if(!url) throw new Error('AUTH_DATABASE_URL is required; authentication must use its restricted database login.');
    globalDb.kinloAuthPool=new pg.Pool({connectionString:url,max:5,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,statement_timeout:10000,lock_timeout:5000,idle_in_transaction_session_timeout:15000,application_name:'kinlo-auth'});
    globalDb.kinloAuthPool.on('connect',client=>client.on('error',()=>console.error('Authentication client connection error (details redacted)')));
    globalDb.kinloAuthPool.on('error',()=>console.error('Authentication database connection error (details redacted)'));
  }
  return globalDb.kinloAuthPool;
}
export async function closeDatabase() {
  if (globalDb.relayPool) { await globalDb.relayPool.end(); delete globalDb.relayPool; }
  if (globalDb.kinloAuthPool) { await globalDb.kinloAuthPool.end(); delete globalDb.kinloAuthPool; }
}
export function useOperatorDatabase() {
  config({path:process.env.OPERATOR_ENV_FILE||'.secrets/operator.env',quiet:true});
  if(globalDb.relayPool) throw new Error('Operator database must be selected before connecting.');
  if(!process.env.MIGRATION_DATABASE_URL) throw new Error('MIGRATION_DATABASE_URL is required for operator commands.');
  process.env.DATABASE_URL=process.env.MIGRATION_DATABASE_URL;
}

// Legacy fixture CLI opt-in ONLY. Never used by HTTP pages, handlers or actions.
export function localWorkspace() {
  if (process.env.RELAY_LOCAL_DEMO !== 'true') {
    throw new Error('Legacy fixture import disabled. RELAY_LOCAL_DEMO=true is only for trusted local CLI use.');
  }
  return 'local-demo';
}
