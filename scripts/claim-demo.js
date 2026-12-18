import { transaction, closeDatabase, useOperatorDatabase } from '../lib/db.js';
import { z } from 'zod';

// Explicit local operator action, never exposed through an HTTP endpoint.
try {
  useOperatorDatabase();
  if(process.env.AUTH_LOCAL_DEVELOPMENT!=='true' || process.env.NODE_ENV==='production') throw new Error('Local development only');
  const email=z.email().parse(process.argv[2]).toLowerCase();
  await transaction(async db=>{
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('membership:local-demo',0))");
    const {rows:[user]}=await db.query('SELECT id FROM auth_users WHERE lower(email)=$1',[email]);
    if(!user) throw new Error('Register first');
    const {rowCount}=await db.query("SELECT workspace_id FROM memberships WHERE workspace_id='local-demo'");
    if(rowCount) throw new Error('Already claimed');
    await db.query("INSERT INTO memberships (workspace_id,user_id,role) VALUES ('local-demo',$1,'admin')",[user.id]);
    await db.query("INSERT INTO audit_events (workspace_id,actor,action,target_id) VALUES ('local-demo',$1,'workspace.legacy.claimed','local-demo')",[user.id]);
  });
  console.log('Existing local-demo workspace assigned. Open onboarding and select it.');
} catch {
  console.error('Claim refused. Enable local development, register the requested email first, and ensure the legacy local-demo workspace exists and has no members.');
  process.exitCode=1;
} finally {await closeDatabase();}
