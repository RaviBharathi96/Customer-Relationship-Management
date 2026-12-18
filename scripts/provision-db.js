import '../lib/db.js'; // Load ignored env files, never print their contents.
import pg from 'pg';
import {config} from 'dotenv';
config({path:process.env.OPERATOR_ENV_FILE||'.secrets/operator.env',quiet:true});
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile, chmod } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';

const identifier=value=>{if(!/^[a-z][a-z0-9_]{0,62}$/.test(value)) throw new Error('Invalid database/role identifier');return '"'+value+'"';};
try {
  if(!process.env.PROVISION_DATABASE_URL || !process.env.MIGRATION_DATABASE_URL) throw new Error('Operator configuration required');
  const ownerURL=new URL(process.env.MIGRATION_DATABASE_URL),database=decodeURIComponent(ownerURL.pathname.slice(1));
  const runtime=process.env.RUNTIME_DB_ROLE||database+'_runtime',auth=process.env.AUTH_DB_ROLE||database+'_auth',backup=process.env.BACKUP_DB_ROLE||database+'_backup';
  [database,runtime,auth,backup].forEach(identifier);
  if(new Set([runtime,auth,backup,decodeURIComponent(ownerURL.username)]).size!==4) throw new Error('Separate roles required');
  // Connect privileged operator directly to the target database, not any default DB.
  const target=new URL(process.env.PROVISION_DATABASE_URL);target.pathname='/'+database;
  const db=new pg.Client({connectionString:target.toString()});
  await db.connect();
  const credentials={};
  try {
    await db.query('BEGIN');
    for(const [kind,role] of Object.entries({runtime,auth,backup})) {
      const password=randomBytes(32).toString('hex');
      const existing=await db.query('SELECT oid FROM pg_roles WHERE rolname=$1',[role]);
      if(existing.rowCount) {
        const owned=await db.query('SELECT 1 FROM pg_class WHERE relowner=$1 LIMIT 1',[existing.rows[0].oid]);
        const inherited=await db.query('SELECT 1 FROM pg_auth_members WHERE member=$1 LIMIT 1',[existing.rows[0].oid]);
        if(owned.rowCount||inherited.rowCount) throw new Error('Refusing an existing owner/inherited role');
      } else await db.query(`CREATE ROLE ${identifier(role)} LOGIN`);
      await db.query(`ALTER ROLE ${identifier(role)} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT ${kind==='backup'?'BYPASSRLS':'NOBYPASSRLS'} PASSWORD '${password}'`);
      await db.query(`ALTER ROLE ${identifier(role)} SET search_path=pg_catalog,public`);
      await db.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${identifier(role)}`);
      await db.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${identifier(role)}`);
      await db.query(`REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM ${identifier(role)}`);
      await db.query(`REVOKE ALL ON SCHEMA public FROM ${identifier(role)}`);
      await db.query(`REVOKE ALL ON DATABASE ${identifier(database)} FROM ${identifier(role)}`);
      await db.query(`GRANT CONNECT ON DATABASE ${identifier(database)} TO ${identifier(role)}`);
      await db.query(`GRANT USAGE ON SCHEMA public TO ${identifier(role)}`);
      const url=new URL(ownerURL);url.username=role;url.password=password;
      credentials[kind]=url.toString();
    }
    await db.query(`REVOKE CONNECT,TEMPORARY ON DATABASE ${identifier(database)} FROM PUBLIC`);
    await db.query('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC');
    const runtimeTables='companies,contacts,timeline_items,goals,commitments,deals,ai_suggestions,invitations,app_rate_limits';
    await db.query(`GRANT SELECT,INSERT,UPDATE ON ${runtimeTables} TO ${identifier(runtime)}`);
    await db.query(`GRANT SELECT,UPDATE,DELETE ON workspaces TO ${identifier(runtime)}`);
    await db.query(`GRANT SELECT ON memberships TO ${identifier(runtime)}`);
    await db.query(`GRANT SELECT,INSERT ON audit_events TO ${identifier(runtime)}`);
    await db.query(`GRANT SELECT ON security_events TO ${identifier(runtime)}`);
    await db.query(`GRANT USAGE ON SEQUENCE audit_events_id_seq TO ${identifier(runtime)}`);
    await db.query(`GRANT EXECUTE ON FUNCTION public.kinlo_user_id(),public.kinlo_workspace_id(),public.kinlo_role(text),public.kinlo_can_read(text),public.kinlo_can_write(text),public.kinlo_is_admin(text),public.kinlo_members(text),public.kinlo_create_workspace(text,text),public.kinlo_change_member(text,text,text),public.kinlo_accept_invitation(text,boolean) TO ${identifier(runtime)}`);
    await db.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON auth_users,auth_accounts,auth_sessions,auth_verifications,auth_rate_limits TO ${identifier(auth)}`);
    await db.query(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${identifier(backup)}`);
    await db.query(`GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO ${identifier(backup)}`);
    await db.query('COMMIT');
  } catch(error) {await db.query('ROLLBACK');throw error;}
  finally {await db.end();}
  const out=resolve(process.env.PROVISION_OUTPUT||'.secrets/database.env');
  await mkdir(dirname(out),{recursive:true,mode:0o700});
  await writeFile(out,`DATABASE_URL=${credentials.runtime}\nAUTH_DATABASE_URL=${credentials.auth}\nBACKUP_DATABASE_URL=${credentials.backup}\n`,{mode:0o600});
  await chmod(out,0o600);
  console.log(`Restricted role credentials written to ${out}. Apply them through your secret manager; never commit this file. Passwords rotate on every provisioning run.`);
} catch(error) {
  console.error('Database provisioning failed. Check operator privileges, role ownership and migrations. Error details are redacted.');
  process.exitCode=1;
}
