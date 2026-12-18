import { config } from 'dotenv';
import pg from 'pg';
import { spawnSync } from 'node:child_process';
config({path:[process.env.OPERATOR_ENV_FILE||'.secrets/operator.env',process.env.BACKUP_ENV_FILE||'.secrets/backup.env'],quiet:true});
const target='kinlo_restore_check_'+Date.now();
let admin,restored,source,created=false;
const quote=v=>'"'+v.replaceAll('"','""')+'"';
try {
 if(!process.env.PROVISION_DATABASE_URL||!process.env.MIGRATION_DATABASE_URL||!process.env.BACKUP_DATABASE_URL||!process.env.RESTORE_AGE_IDENTITY||!process.argv[2]) throw new Error('Operator configuration required');
 const migration=new URL(process.env.MIGRATION_DATABASE_URL),owner=decodeURIComponent(migration.username);
 admin=new pg.Client({connectionString:process.env.PROVISION_DATABASE_URL});await admin.connect();
 await admin.query(`CREATE DATABASE ${quote(target)} OWNER ${quote(owner)}`);created=true;
 const url=new URL(migration);url.pathname='/'+target;
 const env={...process.env,PGHOST:url.hostname,PGPORT:url.port||'5432',PGDATABASE:target,PGUSER:owner,PGPASSWORD:decodeURIComponent(url.password),RESTORE_CONFIRM_DATABASE:target};
 for(const [key,value] of url.searchParams) {const map={sslmode:'PGSSLMODE',sslrootcert:'PGSSLROOTCERT'};if(map[key]) env[map[key]]=value;}
 env.PATH=[process.env.PG_BIN_DIR||(process.platform==='darwin'?'/opt/homebrew/opt/postgresql@17/bin':''),env.PATH].filter(Boolean).join(':');
 const result=spawnSync('bash',['ops/restore.sh',process.argv[2]],{env,stdio:['ignore','pipe','pipe'],timeout:120000});
 if(result.status!==0) throw new Error('Restore failed');
 restored=new pg.Client({connectionString:url.toString()});await restored.connect();
 source=new pg.Client({connectionString:process.env.BACKUP_DATABASE_URL});await source.connect();
 const tables=(await restored.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(r=>r.tablename);
 let compared=0;
 for(const table of tables) {
  const countSql=`SELECT count(*)::int AS n FROM public.${quote(table)}`;
  const after=(await restored.query(countSql)).rows[0].n;
  if(['auth_sessions','auth_verifications'].includes(table)) {if(after!==0) throw new Error('Sessions/recovery links revived');continue;}
  const before=(await source.query(countSql)).rows[0].n;
  if(before!==after) throw new Error('Count mismatch: run this drill against a quiescent source/known snapshot');
  compared++;
 }
 const {rows:[checks]}=await restored.query("SELECT count(*)::int AS n FROM pg_constraint WHERE connamespace='public'::regnamespace AND NOT convalidated");
 if(checks.n!==0) throw new Error('Unvalidated constraints');
 const {rows:[rls]}=await restored.query("SELECT count(*)::int AS n FROM pg_class WHERE relnamespace='public'::regnamespace AND relrowsecurity");
 if(rls.n!==13) throw new Error('Missing RLS');
 console.log(`Encrypted restore drill passed: ${compared} table counts matched, 13 RLS tables present, constraints validated, old sessions/recovery links invalidated. Temporary DB will be removed.`);
} catch {console.error('Encrypted restore drill failed. Check operator/key configuration, dump integrity, and whether source data changed since backup. Details redacted.');process.exitCode=1;}
finally {
 if(restored) await restored.end();if(source) await source.end();
 if(created) await admin.query(`DROP DATABASE ${quote(target)} WITH (FORCE)`);
 if(admin) await admin.end();
}
