import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { transaction, closeDatabase, useOperatorDatabase } from '../lib/db.js';

export async function migrate() {
  const dir=new URL('../db/migrations/',import.meta.url);
  await transaction(async client=>{
    await client.query("SELECT pg_advisory_xact_lock(hashtext('relay-schema-migrations'))");
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
    for(const name of (await readdir(dir)).filter(f=>f.endsWith('.sql')).sort()) {
      const sql=await readFile(new URL(name,dir),'utf8');
      const checksum=createHash('sha256').update(sql).digest('hex');
      const {rows:[existing]}=await client.query('SELECT checksum FROM schema_migrations WHERE name=$1',[name]);
      if(existing) {
        if(existing.checksum!==checksum) throw new Error(`Applied migration was modified: ${name}`);
        continue;
      }
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name,checksum) VALUES ($1,$2)',[name,checksum]);
      console.log(`Applied ${name}`);
    }
  });
}
if(process.argv[1]===fileURLToPath(import.meta.url)) {
  try { useOperatorDatabase(); await migrate(); console.log('Database migrations are current.'); }
  catch { console.error('Migration failed. Check database access and migration integrity; database error details are not logged.'); process.exitCode=1; }
  finally { await closeDatabase(); }
}
