import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { pool,closeDatabase,setDatabaseIdentity,transaction } from '../lib/db.js';
import { assertRestrictedDatabases } from '../lib/database-check.js';
import { migrate } from '../scripts/migrate.js';
import { createWorkspace,createForUser,readForUser,exportForUser,deleteForUser,desktopBudget } from '../lib/access.js';
const ownerURL=process.env.TEST_DATABASE_URL,runtimeURL=process.env.TEST_RUNTIME_DATABASE_URL,authURL=process.env.TEST_AUTH_DATABASE_URL;
if(!ownerURL||!runtimeURL||!authURL||!new URL(ownerURL).pathname.endsWith('_test')||new URL(ownerURL).pathname!==new URL(runtimeURL).pathname) throw new Error('Provision separate test runtime/auth credentials first.');
process.env.DATABASE_URL=ownerURL;
const owner=new pg.Pool({connectionString:ownerURL});
const raw=new pg.Pool({connectionString:runtimeURL,max:1});
const auth=new pg.Pool({connectionString:authURL});
const admin=randomUUID(),viewer=randomUUID(),outsider=randomUUID();
let workspace,other,company;
async function scoped(user,ws,work) {
 const db=await raw.connect();try{await db.query('BEGIN');await setDatabaseIdentity(db,user,ws);const r=await work(db);await db.query('COMMIT');return r;}
 catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
}
before(async()=>{
 await migrate();await closeDatabase();process.env.DATABASE_URL=runtimeURL;process.env.AUTH_DATABASE_URL=authURL;
 for(const id of [admin,viewer,outsider]) await owner.query('INSERT INTO auth_users(id,name,email,"emailVerified") VALUES($1,$2,$3,true)',[id,'RLS Test',id+'@example.test']);
 workspace=await createWorkspace(admin,{name:'RLS tenant A'});other=await createWorkspace(outsider,{name:'RLS tenant B'});
 await owner.query("INSERT INTO memberships(workspace_id,user_id,role) VALUES($1,$2,'viewer')",[workspace,viewer]);
 company=await createForUser(admin,workspace,'companies',{name:'RLS private A'});
 await createForUser(outsider,other,'companies',{name:'RLS private B'});
});
after(async()=>{
 await owner.query('DELETE FROM workspaces WHERE id=ANY($1::text[])',[[workspace,other].filter(Boolean)]);
 await owner.query('DELETE FROM auth_users WHERE id=ANY($1::text[])',[[admin,viewer,outsider]]);
 await owner.query("DELETE FROM app_rate_limits WHERE split_part(key,':',1)=ANY($1::text[])",[[admin,viewer,outsider]]);
 await owner.query('DELETE FROM security_events WHERE actor=ANY($1::text[])',[[admin,viewer,outsider]]);
 await Promise.all([owner.end(),raw.end(),auth.end(),closeDatabase()]);
});
test('runtime is non-owner, non-superuser, cannot bypass RLS or change schema',async()=>{
 const {rows:[role]}=await raw.query('SELECT rolsuper,rolbypassrls,rolcreaterole,rolcreatedb FROM pg_roles WHERE rolname=current_user');
 assert.deepEqual(role,{rolsuper:false,rolbypassrls:false,rolcreaterole:false,rolcreatedb:false});
 assert.equal((await raw.query('SELECT 1 FROM pg_class WHERE relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)')).rowCount,0);
 await assert.rejects(raw.query('ALTER TABLE companies DISABLE ROW LEVEL SECURITY'),e=>e.code==='42501');
 await assert.rejects(raw.query('CREATE TABLE public.unauthorized(id text)'),e=>e.code==='42501');
 await assert.rejects(raw.query('SELECT * FROM schema_migrations'),e=>e.code==='42501');
});
test('readiness rejects accidental auth-table write grants and validates safe roles',async()=>{
 await assertRestrictedDatabases();
 const role='"'+decodeURIComponent(new URL(runtimeURL).username).replaceAll('"','""')+'"';
 await owner.query('GRANT UPDATE ON auth_sessions TO '+role);
 try {await assert.rejects(assertRestrictedDatabases(),/unsafe/);}
 finally {await owner.query('REVOKE UPDATE ON auth_sessions FROM '+role);}
 await assertRestrictedDatabases();
 await owner.query('ALTER TABLE workspaces DISABLE TRIGGER kinlo_workspace_deletion_audit');
 try {await assert.rejects(assertRestrictedDatabases(),/audit trigger is not enabled/);}
 finally {await owner.query('ALTER TABLE workspaces ENABLE TRIGGER kinlo_workspace_deletion_audit');}
});
test('database timeouts apply and a terminated transaction connection is discarded',async()=>{
 const {rows:[settings]}=await pool().query("SELECT current_setting('lock_timeout') AS lock,current_setting('idle_in_transaction_session_timeout') AS idle");
 assert.deepEqual(settings,{lock:'5s',idle:'15s'});
 await assert.rejects(transaction(db=>db.query('SELECT pg_terminate_backend(pg_backend_pid())')));
 assert.equal((await pool().query('SELECT 1 AS ok')).rows[0].ok,1);
});
test('desktop budget commits independently and denies requests at the cap',async()=>{
 await owner.query("INSERT INTO app_rate_limits(key,window_start,count) VALUES($1,now(),299)",[admin+':desktop-write']);
 await desktopBudget(admin,true);
 await assert.rejects(desktopBudget(admin,true),/Too many requests/);
 assert.equal((await owner.query('SELECT count FROM app_rate_limits WHERE key=$1',[admin+':desktop-write'])).rows[0].count,300);
});
test('missing tenant context defaults to zero rows and pooled connections do not retain identity',async()=>{
 assert.equal((await raw.query('SELECT * FROM companies')).rowCount,0);
 await scoped(admin,workspace,async db=>assert.equal((await db.query('SELECT * FROM companies')).rowCount,1));
 assert.equal((await raw.query('SELECT * FROM companies')).rowCount,0);
 await assert.rejects(raw.query("INSERT INTO companies(workspace_id,id,name) VALUES($1,$2,'Denied')",[workspace,randomUUID()]),e=>e.code==='42501');
});
test('unscoped SQL cannot read or update another tenant and viewers cannot write',async()=>{
 await scoped(admin,workspace,async db=>{
  assert.deepEqual((await db.query('SELECT name FROM companies')).rows,[{name:'RLS private A'}]);
  assert.equal((await db.query("UPDATE companies SET name='Attack' WHERE workspace_id=$1",[other])).rowCount,0);
 });
 await scoped(viewer,workspace,async db=>{
  assert.equal((await db.query('SELECT id FROM companies')).rowCount,1);
  assert.equal((await db.query("UPDATE companies SET name='Attack'")).rowCount,0);
 });
 await assert.rejects(scoped(viewer,workspace,db=>db.query("INSERT INTO companies(workspace_id,id,name) VALUES($1,$2,'Attack')",[workspace,randomUUID()])),e=>e.code==='42501');
 assert.equal((await readForUser(admin,workspace)).companies[0].name,'RLS private A');
});
test('runtime cannot read password/session/verification tables or mutate membership/audits directly',async()=>{
 for(const table of ['auth_users','auth_accounts','auth_sessions','auth_verifications']) await assert.rejects(raw.query('SELECT * FROM '+table),e=>e.code==='42501');
 await assert.rejects(scoped(admin,workspace,db=>db.query("UPDATE memberships SET role='admin' WHERE user_id=$1",[viewer])),e=>e.code==='42501');
 await assert.rejects(scoped(admin,workspace,db=>db.query('DELETE FROM audit_events')),e=>e.code==='42501');
 await assert.rejects(scoped(admin,workspace,db=>db.query('DELETE FROM companies')),e=>e.code==='42501');
});
test('authentication credentials cannot read CRM data or invoke tenant routines',async()=>{
 await assert.rejects(auth.query('SELECT * FROM companies'),e=>e.code==='42501');
 await assert.rejects(auth.query('SELECT public.kinlo_role($1)',[workspace]),e=>e.code==='42501');
 await assert.rejects(auth.query('SELECT * FROM memberships'),e=>e.code==='42501');
});
test('admin export excludes auth secrets; deletion is scoped, confirmed and audited',async()=>{
 await assert.rejects(exportForUser(viewer,workspace));
 const data=await exportForUser(admin,workspace);assert.equal(data.companies[0].id,company.id);
 assert.equal(data.auth_sessions,undefined);assert.equal(data.auth_accounts,undefined);
 await assert.rejects(deleteForUser(viewer,workspace,'RLS tenant A'));
 await assert.rejects(deleteForUser(admin,workspace,'Wrong name'));
 const disposable=await createWorkspace(admin,{name:'Delete only this workspace',loadDemo:true});
 await deleteForUser(admin,disposable,'Delete only this workspace');
 assert.equal((await owner.query('SELECT 1 FROM workspaces WHERE id=$1',[disposable])).rowCount,0);
 assert.equal((await owner.query('SELECT 1 FROM companies WHERE workspace_id=$1',[disposable])).rowCount,0);
 assert.equal((await owner.query("SELECT 1 FROM security_events WHERE target_id=$1 AND actor=$2",[disposable,admin])).rowCount,1);
 assert.equal((await readForUser(admin,workspace)).companies[0].id,company.id);
});
test('the database writes the deletion ledger atomically and the runtime cannot write it directly',async()=>{
 const id=await createWorkspace(admin,{name:'Deletion audit fixture'});
 const countEvents=async()=>(await owner.query('SELECT actor,action FROM security_events WHERE target_id=$1',[id])).rows;
 try {
  await assert.rejects(scoped(admin,id,db=>db.query("INSERT INTO security_events(actor,action,target_id) VALUES($1,'workspace.deleted',$2)",[admin,id])),e=>e.code==='42501');
  await assert.rejects(scoped(admin,id,async db=>{
   assert.equal((await db.query('DELETE FROM workspaces WHERE id=$1',[id])).rowCount,1);
   assert.equal((await db.query('SELECT target_id FROM security_events WHERE target_id=$1',[id])).rowCount,1);
   throw new Error('fixture rollback');
  }),/fixture rollback/);
  assert.deepEqual(await countEvents(),[]);
  assert.equal((await owner.query('SELECT 1 FROM workspaces WHERE id=$1',[id])).rowCount,1);
  await scoped(admin,id,db=>db.query('DELETE FROM workspaces WHERE id=$1',[id]));
  assert.deepEqual(await countEvents(),[{actor:admin,action:'workspace.deleted'}]);
 } finally {
  await owner.query('DELETE FROM workspaces WHERE id=$1',[id]);
  await owner.query('DELETE FROM security_events WHERE target_id=$1',[id]);
 }
});
test('security-definer metadata and membership routines reject unauthorized callers',async()=>{
 await assert.rejects(scoped(viewer,workspace,db=>db.query('SELECT * FROM public.kinlo_members($1)',[workspace])),e=>e.code==='42501');
 await assert.rejects(scoped(outsider,other,db=>db.query('SELECT public.kinlo_change_member($1,$2,$3)',[workspace,viewer,'admin'])),e=>e.code==='42501');
 await assert.rejects(scoped(admin,workspace,db=>db.query('SELECT public.kinlo_change_member($1,$2,$3)',[workspace,admin,'remove'])),e=>e.code==='P0001');
 assert.equal((await readForUser(admin,workspace)).members.length,2);
});
