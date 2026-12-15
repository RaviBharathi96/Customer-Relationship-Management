import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { z } from 'zod';
import { transaction } from './db.js';
import * as records from './repository.js';
import { seed } from './demo-data.js';

export class AccessDenied extends Error {
  constructor() { super('You do not have permission to access this workspace or perform this action.'); this.name='AccessDenied'; }
}
const roles=z.enum(['admin','member','viewer']);
const name=z.string().trim().min(1).max(200);
const tokenHash=token=>createHash('sha256').update(token).digest('hex');
const audit=(db,workspaceId,userId,action,target)=>db.query('INSERT INTO audit_events (workspace_id,actor,action,target_id) VALUES ($1,$2,$3,$4)',[workspaceId,userId,action,target]);
async function lockWorkspace(db,workspaceId,exclusive=false) {
  await db.query(`SELECT pg_advisory_xact_lock${exclusive?'':'_shared'}(hashtextextended($1,0))`,['membership:'+workspaceId]);
}
export async function requireMembership(db,userId,workspaceId,permission='read') {
  if(!userId || !workspaceId || !['read','write','admin'].includes(permission)) throw new AccessDenied();
  const {rows:[m]}=await db.query('SELECT role FROM memberships WHERE workspace_id=$1 AND user_id=$2',[workspaceId,userId]);
  if(!m || (permission==='write' && m.role==='viewer') || (permission==='admin' && m.role!=='admin')) throw new AccessDenied();
  return m;
}
export async function withMembership(userId,workspaceId,permission,work,{exclusive=false}={}) {
  return transaction(async db=>{
    await lockWorkspace(db,workspaceId,exclusive);
    const membership=await requireMembership(db,userId,workspaceId,permission);
    return work(db,membership);
  });
}
// This is the only record service imported by request handlers/actions.
// Identity is derived from a verified session, never a form field.
export async function readForUser(userId,workspaceId) {
  return withMembership(userId,workspaceId,'read',async(db,m)=>{
    const data=await records.readWorkspace(workspaceId,db);
    data.role=m.role;
    if(m.role==='admin') {
      data.members=(await db.query('SELECT m.user_id AS id,m.role,u.name,u.email FROM memberships m JOIN auth_users u ON u.id=m.user_id WHERE m.workspace_id=$1 ORDER BY m.created_at,m.user_id',[workspaceId])).rows;
      data.invitations=(await db.query('SELECT id,email,role,expires_at,accepted_at,revoked_at FROM invitations WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 100',[workspaceId])).rows;
    } else {data.members=[];data.invitations=[];}
    return data;
  });
}
export async function createForUser(userId,workspaceId,kind,input) {
  // AI suggestions are generated only by the scoped analysis flow, not raw user payloads.
  if(!['companies','contacts','timeline','commitments','deals','goals'].includes(kind)) throw new AccessDenied();
  return withMembership(userId,workspaceId,'write',db=>records.createRecord(workspaceId,kind,input,db));
}
export const updateRelationshipForUser=(u,w,kind,id,input)=>withMembership(u,w,'write',async db=>{
  if (await records.updateRelationship(w,kind,id,input,db)) await audit(db,w,u,kind+'.updated',id);
});
export const archiveRelationshipForUser=(u,w,kind,id,archive)=>withMembership(u,w,'write',async db=>{
  if (await records.setRelationshipArchived(w,kind,id,archive,db)) await audit(db,w,u,kind+(archive?'.archived':'.restored'),id);
});
export const analyzeForUser=(u,w,id)=>withMembership(u,w,'write',async db=>{
  await consumeLimit(db,u,'analyze',100);
  return records.analyzeTimeline(w,id,db);
});
export const reviewForUser=(u,w,id,input)=>withMembership(u,w,'write',db=>records.reviewSuggestion(w,id,input,u,db));
export const completeForUser=(u,w,id)=>withMembership(u,w,'write',db=>records.toggleCommitment(w,id,db));
export const moveForUser=(u,w,id,stage)=>withMembership(u,w,'write',db=>records.updateDealStage(w,id,stage,db));
export const settingsForUser=(u,w,input)=>withMembership(u,w,'admin',async db=>{
  await records.updateSettings(w,input,db); await audit(db,w,u,'workspace.settings',w);
});
export async function listWorkspaces(userId) {
  if(!userId) throw new AccessDenied();
  return transaction(async db=>(await db.query('SELECT w.id,w.name,m.role FROM memberships m JOIN workspaces w ON w.id=m.workspace_id WHERE m.user_id=$1 ORDER BY w.created_at,w.id',[userId])).rows);
}
async function consumeLimit(db,userId,action,max) {
  // Atomic UPSERT: concurrent requests cannot bypass the count.
  const {rows:[r]}=await db.query(`INSERT INTO app_rate_limits (key,window_start,count) VALUES ($1,now(),1)
    ON CONFLICT (key) DO UPDATE SET count=CASE WHEN app_rate_limits.window_start < now()-interval '1 hour' THEN 1 ELSE app_rate_limits.count+1 END,
    window_start=CASE WHEN app_rate_limits.window_start < now()-interval '1 hour' THEN now() ELSE app_rate_limits.window_start END RETURNING count`,[userId+':'+action]);
  if(r.count>max) throw new Error('Too many requests. Please try again later.');
}
export async function createWorkspace(userId,input) {
  const data=z.object({name,loadDemo:z.boolean().default(false)}).parse(input);
  return transaction(async db=>{
    const {rowCount}=await db.query('SELECT id FROM auth_users WHERE id=$1',[userId]);
    if(!rowCount) throw new AccessDenied();
    await consumeLimit(db,userId,'create-workspace',10);
    const workspaceId=randomUUID();
    await db.query('INSERT INTO workspaces (id,name) VALUES ($1,$2)',[workspaceId,data.name]);
    await db.query("INSERT INTO memberships (workspace_id,user_id,role) VALUES ($1,$2,'admin')",[workspaceId,userId]);
    if(data.loadDemo) {
      const data=seed();
      for(const kind of ['companies','contacts','timeline','suggestions','commitments','deals','goals']) {
        for(const item of data[kind]) await records.insertRecord(db,workspaceId,kind,item,item.id);
      }
    }
    await audit(db,workspaceId,userId,'workspace.created',workspaceId);
    return workspaceId;
  });
}
export async function inviteMember(userId,workspaceId,input) {
  const data=z.object({email:z.email().max(320).transform(e=>e.toLowerCase()),role:roles}).parse(input);
  return withMembership(userId,workspaceId,'admin',async db=>{
    await consumeLimit(db,userId,'invite',30);
    const token=randomBytes(32).toString('base64url'),id=randomUUID();
    await db.query("INSERT INTO invitations (id,workspace_id,email,role,token_hash,invited_by,expires_at) VALUES ($1,$2,$3,$4,$5,$6,now()+interval '7 days')",[id,workspaceId,data.email,data.role,tokenHash(token),userId]);
    await audit(db,workspaceId,userId,'invitation.created',id);
    return {id,token,email:data.email};
  });
}
export async function revokeInvitation(userId,workspaceId,id) {
  return withMembership(userId,workspaceId,'admin',async db=>{
    const result=await db.query('UPDATE invitations SET revoked_at=now() WHERE workspace_id=$1 AND id=$2 AND accepted_at IS NULL AND revoked_at IS NULL',[workspaceId,id]);
    if(result.rowCount) await audit(db,workspaceId,userId,'invitation.revoked',id);
  });
}
export async function acceptInvitation(userId,token) {
  z.string().regex(/^[A-Za-z0-9_-]{43}$/).parse(token);
  // Commit the limit before validation so unsuccessful token guesses count too.
  await transaction(db=>consumeLimit(db,userId,'accept-invite',60));
  return transaction(async db=>{
    // Read only the workspace ID first; re-read with a row lock after workspace lock.
    const {rows:[candidate]}=await db.query('SELECT workspace_id FROM invitations WHERE token_hash=$1',[tokenHash(token)]);
    if(!candidate) throw new AccessDenied();
    await lockWorkspace(db,candidate.workspace_id,true);
    const {rows:[i]}=await db.query('SELECT * FROM invitations WHERE token_hash=$1 FOR UPDATE',[tokenHash(token)]);
    const {rows:[user]}=await db.query('SELECT email,"emailVerified" FROM auth_users WHERE id=$1',[userId]);
    const local=process.env.AUTH_LOCAL_DEVELOPMENT==='true' && process.env.NODE_ENV!=='production';
    if(!i || !user || user.email.toLowerCase()!==i.email || (!user.emailVerified&&!local) || i.accepted_at || i.revoked_at || new Date(i.expires_at)<=new Date()) throw new AccessDenied();
    // Existing members retain their role; an invitation cannot silently escalate them.
    await db.query('INSERT INTO memberships (workspace_id,user_id,role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',[i.workspace_id,userId,i.role]);
    await db.query('UPDATE invitations SET accepted_at=now() WHERE id=$1',[i.id]);
    await audit(db,i.workspace_id,userId,'invitation.accepted',i.id);
    return i.workspace_id;
  });
}
export async function changeMember(userId,workspaceId,targetId,role) {
  if(role!=='remove') roles.parse(role);
  return withMembership(userId,workspaceId,'admin',async db=>{
    const {rows:[target]}=await db.query('SELECT role FROM memberships WHERE workspace_id=$1 AND user_id=$2',[workspaceId,targetId]);
    if(!target) throw new AccessDenied();
    if(target.role==='admin' && role!=='admin') {
      const {rows:[r]}=await db.query("SELECT count(*)::int AS count FROM memberships WHERE workspace_id=$1 AND role='admin'",[workspaceId]);
      if(r.count<=1) throw new Error('A workspace must retain at least one administrator.');
    }
    if(role==='remove') await db.query('DELETE FROM memberships WHERE workspace_id=$1 AND user_id=$2',[workspaceId,targetId]);
    else await db.query('UPDATE memberships SET role=$3 WHERE workspace_id=$1 AND user_id=$2',[workspaceId,targetId,role]);
    await audit(db,workspaceId,userId,'membership.'+(role==='remove'?'removed':'role.'+role),targetId);
  },{exclusive:true});
}
