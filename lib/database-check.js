import { pool,authPool } from './db.js';
const tenantTables=['workspaces','memberships','companies','contacts','timeline_items','goals','commitments','deals','ai_suggestions','invitations','audit_events','app_rate_limits','security_events'];
const authTables=['auth_users','auth_accounts','auth_sessions','auth_verifications','auth_rate_limits'];
const privileges=['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'];
async function denyGrants(db,tables,permissions=privileges) {
 const {rows:[r]}=await db.query(`SELECT EXISTS(SELECT 1 FROM unnest($1::text[]) t CROSS JOIN unnest($2::text[]) p WHERE has_table_privilege(current_user,'public.'||t,p)) AS unsafe`,[tables,permissions]);
 if(r.unsafe) throw new Error('Database separation/grants are unsafe.');
}
export async function assertRestrictedDatabases() {
 const runtime=pool(),authentication=authPool();
 for(const db of [runtime,authentication]) {
  const {rows:[r]}=await db.query(`SELECT r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolreplication,
   EXISTS(SELECT 1 FROM pg_class c WHERE c.relowner=r.oid AND c.relnamespace='public'::regnamespace) AS owns_tables,
   EXISTS(SELECT 1 FROM pg_proc p WHERE p.proowner=r.oid) AS owns_functions,
   EXISTS(SELECT 1 FROM pg_database d WHERE d.datdba=r.oid) AS owns_database,
   EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspowner=r.oid OR has_schema_privilege(current_user,n.oid,'CREATE')) AS can_create_schema_objects,
   has_database_privilege(current_user,current_database(),'CREATE') AS can_create_schema,
   has_database_privilege(current_user,current_database(),'TEMP') AS can_create_temp,
   EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid) AS inherits_roles
   FROM pg_roles r WHERE r.rolname=current_user`);
  if(!r||Object.values(r).some(Boolean)) throw new Error('Unsafe database role: runtime/auth must be non-owner, non-privileged and unable to create schema objects.');
 }
 const {rows:[rls]}=await runtime.query(`SELECT count(*)::int AS count FROM pg_class WHERE relnamespace='public'::regnamespace AND relname=ANY($1::text[]) AND relrowsecurity`,[tenantTables]);
 if(rls.count!==tenantTables.length) throw new Error('Required tenant RLS policies are not enabled.');
 const {rows:[{enabled}]}=await runtime.query(`SELECT EXISTS (
   SELECT 1 FROM pg_trigger WHERE tgrelid='public.workspaces'::regclass
     AND tgname='kinlo_workspace_deletion_audit' AND tgtype=11 AND tgenabled IN ('O','A')
     AND tgfoid=to_regprocedure('public.kinlo_audit_workspace_deletion()')
 ) AS enabled`);
 if(!enabled) throw new Error('Required workspace deletion audit trigger is not enabled.');
 await denyGrants(runtime,authTables);
 await denyGrants(runtime,['workspaces'],['INSERT','TRUNCATE','REFERENCES','TRIGGER']);
 await denyGrants(runtime,['memberships'],privileges.filter(p=>p!=='SELECT'));
 await denyGrants(runtime,['audit_events','security_events'],['UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']);
 await denyGrants(runtime,tenantTables.filter(t=>t!=='workspaces'),['DELETE','TRUNCATE']);
 await denyGrants(authentication,tenantTables);
 const {rows:[authRoutines]}=await authentication.query("SELECT EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE 'kinlo_%' AND has_function_privilege(current_user,oid,'EXECUTE')) AS unsafe");
 if(authRoutines.unsafe) throw new Error('Authentication credentials must not execute CRM identity/tenant routines.');
 const {rows:[publicFunctions]}=await runtime.query(`SELECT count(*)::int AS count FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.pronamespace='public'::regnamespace AND p.proname LIKE 'kinlo_%' AND a.grantee=0 AND a.privilege_type='EXECUTE'`);
 if(publicFunctions.count) throw new Error('Security routines must not be executable by PUBLIC.');
}
