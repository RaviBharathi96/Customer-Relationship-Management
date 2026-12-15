import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { pool, closeDatabase } from '../lib/db.js';
import { migrate } from '../scripts/migrate.js';
import { AccessDenied, createWorkspace, listWorkspaces, readForUser, createForUser, analyzeForUser, reviewForUser, completeForUser, moveForUser, settingsForUser, inviteMember, acceptInvitation, changeMember, revokeInvitation, withMembership, updateRelationshipForUser, archiveRelationshipForUser } from '../lib/access.js';

const url=process.env.TEST_DATABASE_URL;
if(!url || !new URL(url).pathname.endsWith('_test') || new URL(url).pathname===new URL(process.env.DATABASE_URL||url).pathname) throw new Error('Unsafe test database');
process.env.DATABASE_URL=url;
const users=Array.from({length:5},()=>randomUUID());
const [admin,member,viewer,outsider,invitee]=users;
const email=id=>id+'@example.test';
let workspace,other,company,timeline,suggestion;
const deny=async promise=>assert.rejects(promise,e=>e instanceof AccessDenied);
before(async()=>{
  await migrate();
  for(const id of users) await pool().query('INSERT INTO auth_users (id,name,email,"emailVerified") VALUES ($1,$2,$3,true)',[id,'Test user',email(id)]);
  workspace=await createWorkspace(admin,{name:'Security test'});
  other=await createWorkspace(outsider,{name:'Other tenant'});
  await pool().query("INSERT INTO memberships (workspace_id,user_id,role) VALUES ($1,$2,'member'),($1,$3,'viewer')",[workspace,member,viewer]);
  company=await createForUser(admin,workspace,'companies',{name:'Private account'});
  timeline=await createForUser(admin,workspace,'timeline',{companyId:company.id,content:'We will send the private report.',author:'Admin'});
  await analyzeForUser(admin,workspace,timeline.id);
  suggestion=(await readForUser(admin,workspace)).suggestions[0];
});
after(async()=>{
  await pool().query('DELETE FROM workspaces WHERE id=ANY($1::text[])',[[workspace,other].filter(Boolean)]);
  await pool().query('DELETE FROM auth_users WHERE id=ANY($1::text[])',[users]);
  await pool().query('DELETE FROM app_rate_limits WHERE split_part(key,\':\',1)=ANY($1::text[])',[users]);
  await closeDatabase();
});
test('workspace creator gets admin; only memberships are discoverable',async()=>{
  assert.equal((await listWorkspaces(admin))[0].id,workspace);
  assert.equal((await readForUser(admin,workspace)).role,'admin');
  assert.equal((await listWorkspaces(outsider)).some(w=>w.id===workspace),false);
  await deny(readForUser(outsider,workspace));
  await deny(readForUser('',workspace));
});
test('viewer can read but every record mutation and AI review is denied server-side',async()=>{
  const data=await readForUser(viewer,workspace);
  assert.equal(data.companies[0].id,company.id);
  assert.deepEqual(data.members,[]);
  assert.deepEqual(data.invitations,[]);
  const inputs={companies:{name:'Blocked'},contacts:{name:'Blocked',email:'blocked@example.test'},timeline:{companyId:company.id,content:'Blocked',author:'Viewer'},goals:{companyId:company.id,title:'Blocked'},deals:{companyId:company.id,title:'Blocked'},commitments:{companyId:company.id,description:'Blocked'}};
  for(const [kind,input] of Object.entries(inputs)) await deny(createForUser(viewer,workspace,kind,input));
  await deny(analyzeForUser(viewer,workspace,timeline.id));
  await deny(reviewForUser(viewer,workspace,suggestion.id,{decision:'approve',description:'Blocked'}));
  await deny(completeForUser(viewer,workspace,'any-id'));
  await deny(moveForUser(viewer,workspace,'any-id','Won'));
  await deny(settingsForUser(viewer,workspace,{workspace:'Blocked',ai:false,inactivity:1}));
});
test('relationship edits and archive operations respect roles and workspace boundaries',async()=>{
  const input={name:'Renamed relationship',status:'Active customer'};
  for(const [kind,record,changes] of [
    ['companies',company,input],
    ['contacts',await createForUser(admin,workspace,'contacts',{companyId:company.id,name:'Original contact',email:'person@example.test'}),{name:'Renamed contact',email:'person@example.test',companyId:company.id}],
  ]) {
    await deny(updateRelationshipForUser(viewer,workspace,kind,record.id,changes));
    await deny(archiveRelationshipForUser(viewer,workspace,kind,record.id,true));
    await updateRelationshipForUser(outsider,other,kind,record.id,changes);
    await archiveRelationshipForUser(outsider,other,kind,record.id,true);
    const read=async()=>(await readForUser(member,workspace))[kind].find(r=>r.id===record.id);
    assert.equal((await read()).name,record.name);
    assert.equal((await read()).archivedAt,null);
    await updateRelationshipForUser(member,workspace,kind,record.id,changes);
    await archiveRelationshipForUser(member,workspace,kind,record.id,true);
    assert.equal((await read()).name,changes.name);
    assert.ok((await read()).archivedAt);
    await archiveRelationshipForUser(member,workspace,kind,record.id,false);
    assert.equal((await read()).archivedAt,null);
  }
  assert.equal((await readForUser(admin,workspace)).timeline[0].id,timeline.id);
});
test('members can edit but cannot manage settings, invitations, or membership',async()=>{
  const deal=await createForUser(member,workspace,'deals',{companyId:company.id,title:'Allowed'});
  await moveForUser(member,workspace,deal.id,'Proposal');
  assert.equal((await readForUser(member,workspace)).deals.find(d=>d.id===deal.id).stage,'Proposal');
  await deny(inviteMember(member,workspace,{email:email(invitee),role:'admin'}));
  await deny(changeMember(member,workspace,member,'admin'));
  await deny(revokeInvitation(member,workspace,'any-id'));
  await deny(settingsForUser(member,workspace,{workspace:'Blocked',ai:false,inactivity:1}));
});
test('foreign-tenant identifiers cannot reach records, analysis, or suggestions',async()=>{
  await deny(createForUser(outsider,workspace,'companies',{name:'Forbidden'}));
  await deny(analyzeForUser(outsider,workspace,timeline.id));
  assert.equal(await analyzeForUser(outsider,other,timeline.id),false);
  assert.equal(await reviewForUser(outsider,other,suggestion.id,{decision:'approve',description:'Forbidden'}),false);
  await assert.rejects(createForUser(outsider,other,'contacts',{name:'Foreign contact',email:'foreign@example.test',companyId:company.id}),e=>e.code==='23503');
  assert.equal((await readForUser(outsider,other)).timeline.length,0);
});
test('review metadata identifies the actual acting user',async()=>{
  await reviewForUser(member,workspace,suggestion.id,{decision:'approve',description:'Reviewed report'});
  const data=await readForUser(admin,workspace);
  assert.equal(data.suggestions[0].reviewer,member);
  const {rows:[event]}=await pool().query("SELECT actor FROM audit_events WHERE workspace_id=$1 AND action='suggestion.approve'",[workspace]);
  assert.equal(event.actor,member);
});
test('invitation tokens are hashed, email-bound, single-use and cannot escalate existing roles',async()=>{
  const invitation=await inviteMember(admin,workspace,{email:email(invitee).toUpperCase(),role:'viewer'});
  const {rows:[stored]}=await pool().query('SELECT token_hash FROM invitations WHERE id=$1',[invitation.id]);
  assert.notEqual(stored.token_hash,invitation.token);
  await deny(acceptInvitation(outsider,invitation.token));
  assert.equal(await acceptInvitation(invitee,invitation.token),workspace);
  await deny(acceptInvitation(invitee,invitation.token));
  assert.equal((await readForUser(invitee,workspace)).role,'viewer');
  const escalation=await inviteMember(admin,workspace,{email:email(invitee),role:'admin'});
  await acceptInvitation(invitee,escalation.token);
  assert.equal((await readForUser(invitee,workspace)).role,'viewer');
});
test('revoked, expired and unverified-recipient invitations are rejected',async()=>{
  const revoked=await inviteMember(admin,workspace,{email:email(outsider),role:'member'});
  await revokeInvitation(admin,workspace,revoked.id);
  await deny(acceptInvitation(outsider,revoked.token));
  const expired=await inviteMember(admin,workspace,{email:email(outsider),role:'member'});
  await pool().query("UPDATE invitations SET expires_at=now()-interval '1 second' WHERE id=$1",[expired.id]);
  await deny(acceptInvitation(outsider,expired.token));
  const unverified=await inviteMember(admin,workspace,{email:email(outsider),role:'member'});
  await pool().query('UPDATE auth_users SET "emailVerified"=false WHERE id=$1',[outsider]);
  const old=process.env.AUTH_LOCAL_DEVELOPMENT;process.env.AUTH_LOCAL_DEVELOPMENT='false';
  try {await deny(acceptInvitation(outsider,unverified.token));}
  finally {process.env.AUTH_LOCAL_DEVELOPMENT=old;await pool().query('UPDATE auth_users SET "emailVerified"=true WHERE id=$1',[outsider]);}
});
test('last-admin protection and immediate revocation apply to subsequent requests',async()=>{
  await assert.rejects(changeMember(admin,workspace,admin,'viewer'),/at least one/);
  await assert.rejects(changeMember(admin,workspace,admin,'remove'),/at least one/);
  await changeMember(admin,workspace,member,'viewer');
  await deny(createForUser(member,workspace,'companies',{name:'Now forbidden'}));
  await changeMember(admin,workspace,member,'remove');
  await deny(readForUser(member,workspace));
  await deny(changeMember(admin,other,outsider,'viewer'));
});
test('membership changes wait for in-flight authorized operations and then take effect',async()=>{
  let release,started;
  const gate=new Promise(resolve=>{release=resolve;});
  const ready=new Promise(resolve=>{started=resolve;});
  const operation=withMembership(viewer,workspace,'read',async()=>{started();await gate;return true;});
  await ready;
  let removed=false;
  const removal=changeMember(admin,workspace,viewer,'remove').then(()=>{removed=true;});
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(removed,false);
  release();await operation;await removal;
  await deny(readForUser(viewer,workspace));
});
test('concurrent admin self-demotions cannot remove the last administrator',async()=>{
  await changeMember(admin,workspace,invitee,'admin');
  const results=await Promise.allSettled([
    changeMember(admin,workspace,admin,'member'),
    changeMember(invitee,workspace,invitee,'member')
  ]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  const {rows:[r]}=await pool().query("SELECT count(*)::int AS count FROM memberships WHERE workspace_id=$1 AND role='admin'",[workspace]);
  assert.equal(r.count,1);
});
test('failed invitation guesses consume a durable per-account rate budget',async()=>{
  const {rows:[r]}=await pool().query('SELECT count FROM app_rate_limits WHERE key=$1',[outsider+':accept-invite']);
  assert.ok(r.count>=4);
});
