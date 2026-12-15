import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { pool, closeDatabase, localWorkspace } from '../lib/db.js';
import { migrate } from '../scripts/migrate.js';
import { createRecord, readWorkspace, analyzeTimeline, reviewSuggestion, updateDealStage, toggleCommitment, updateSettings, importWorkspace } from '../lib/repository.js';
import { seed } from '../lib/demo-data.js';

const testUrl=process.env.TEST_DATABASE_URL;
if(!testUrl) throw new Error('Set TEST_DATABASE_URL to a separate disposable PostgreSQL database ending in _test.');
const parsed=new URL(testUrl);
if(!decodeURIComponent(parsed.pathname).endsWith('_test') || parsed.pathname===new URL(process.env.DATABASE_URL||testUrl).pathname) throw new Error('Unsafe test database configuration');
process.env.DATABASE_URL=testUrl;
const a='test-'+randomUUID(), b='test-'+randomUUID();
let company, timeline;
before(async()=>{
  await migrate();
  await pool().query('INSERT INTO workspaces (id,name) VALUES ($1,$2),($3,$4)',[a,'Workspace A',b,'Workspace B']);
  company=await createRecord(a,'companies',{name:'Test customer'});
});
after(async()=>{
  await pool().query('DELETE FROM workspaces WHERE id=ANY($1::text[])',[[a,b,a+'-import',a+'-bad']]);
  await closeDatabase();
});
test('legacy fixture CLI gate fails closed without explicit opt-in',()=>{
  const old=process.env.RELAY_LOCAL_DEMO;
  delete process.env.RELAY_LOCAL_DEMO;
  assert.throws(()=>localWorkspace(),/disabled/);
  process.env.RELAY_LOCAL_DEMO='true';
  assert.equal(localWorkspace(),'local-demo');
  if(old===undefined) delete process.env.RELAY_LOCAL_DEMO; else process.env.RELAY_LOCAL_DEMO=old;
});
test('companies, contacts, commitments, deals and goals persist; updates survive reconnection',async()=>{
  await createRecord(a,'contacts',{name:'Test Person',email:'person@example.test',companyId:company.id});
  const task=await createRecord(a,'commitments',{companyId:company.id,description:'Send proposal',due:'2030-01-02'});
  const deal=await createRecord(a,'deals',{companyId:company.id,title:'Discovery',value:'1234.56'});
  await createRecord(a,'goals',{companyId:company.id,title:'Improve onboarding'});
  await toggleCommitment(a,task.id);
  await updateDealStage(a,deal.id,'Proposal');
  await updateSettings(a,{workspace:'Renamed workspace',ai:true,inactivity:45});
  await closeDatabase();
  const data=await readWorkspace(a);
  assert.equal(data.contacts[0].companyId,company.id);
  assert.equal(data.commitments.find(t=>t.id===task.id).status,'completed');
  assert.equal(data.commitments.find(t=>t.id===task.id).due,'2030-01-02');
  assert.equal(data.deals.find(d=>d.id===deal.id).value,'1234.56');
  assert.equal(data.deals.find(d=>d.id===deal.id).stage,'Proposal');
  assert.equal(data.goals.length,1);
  assert.equal(data.settings.inactivity,45);
});
test('scoped reads, writes and foreign keys reject cross-workspace references',async()=>{
  assert.equal((await readWorkspace(b)).companies.length,0);
  await assert.rejects(createRecord(b,'contacts',{name:'Wrong workspace',email:'wrong@example.test',companyId:company.id}),e=>e.code==='23503');
  await assert.rejects(createRecord(b,'commitments',{companyId:company.id,description:'Wrong workspace'}),e=>e.code==='23503');
  const deal=await createRecord(a,'deals',{companyId:company.id,title:'Scoped deal'});
  await updateDealStage(b,deal.id,'Lost');
  assert.equal((await readWorkspace(a)).deals.find(d=>d.id===deal.id).stage,'Lead');
});
test('analysis is idempotent under concurrency and cannot retrieve a different workspace item',async()=>{
  timeline=await createRecord(a,'timeline',{companyId:company.id,content:'We will send the proposal.',author:'Demo tester'});
  assert.equal(await analyzeTimeline(b,timeline.id),false);
  await Promise.all(Array.from({length:12},()=>analyzeTimeline(a,timeline.id)));
  const data=await readWorkspace(a);
  assert.equal(data.suggestions.filter(s=>s.sourceId===timeline.id).length,1);
  assert.equal(data.timeline.find(t=>t.id===timeline.id).analyzed,true);
});
test('concurrent approval creates exactly one commitment and one audit event',async()=>{
  const {suggestions}=await readWorkspace(a);
  const s=suggestions.find(s=>s.sourceId===timeline.id);
  assert.equal(await reviewSuggestion(b,s.id,{decision:'approve',description:'Wrong workspace'},'tester'),false);
  const results=await Promise.all(Array.from({length:16},()=>reviewSuggestion(a,s.id,{decision:'approve',description:'Send reviewed proposal',due:'2030-02-03'},'tester')));
  assert.equal(results.filter(Boolean).length,1);
  const data=await readWorkspace(a);
  const commitments=data.commitments.filter(c=>c.suggestionId===s.id);
  assert.equal(commitments.length,1);
  assert.equal(commitments[0].description,'Send reviewed proposal');
  assert.equal(commitments[0].sourceId,timeline.id);
  assert.equal(data.suggestions.find(x=>x.id===s.id).reviewer,'tester');
  const {rows:[audit]}=await pool().query('SELECT count(*)::int AS count FROM audit_events WHERE workspace_id=$1 AND target_id=$2',[a,s.id]);
  assert.equal(audit.count,1);
  await assert.rejects(createRecord(a,'commitments',{companyId:company.id,description:'Duplicate',suggestionId:s.id}),e=>e.code==='23505');
});
test('rejection creates no commitment and cannot be reversed by a retry',async()=>{
  const t=await createRecord(a,'timeline',{companyId:company.id,content:'We will share the report.',author:'Tester'});
  await analyzeTimeline(a,t.id);
  const s=(await readWorkspace(a)).suggestions.find(s=>s.sourceId===t.id);
  assert.equal(await reviewSuggestion(a,s.id,{decision:'reject'},'tester'),true);
  assert.equal(await reviewSuggestion(a,s.id,{decision:'approve',description:'Should not exist'},'tester'),false);
  assert.equal((await readWorkspace(a)).commitments.filter(c=>c.suggestionId===s.id).length,0);
});
test('approval rolls back the commitment if audit insertion fails',async()=>{
  const t=await createRecord(a,'timeline',{companyId:company.id,content:'We will prepare the agenda.',author:'Tester'});
  await analyzeTimeline(a,t.id);
  const s=(await readWorkspace(a)).suggestions.find(s=>s.sourceId===t.id);
  // Temporary constraint is isolated to this disposable test workspace.
  await pool().query(`ALTER TABLE audit_events ADD CONSTRAINT test_audit_failure CHECK (actor <> 'fail-audit-test')`);
  try {
    await assert.rejects(reviewSuggestion(a,s.id,{decision:'approve',description:'Prepare agenda'},'fail-audit-test'),e=>e.code==='23514');
    const data=await readWorkspace(a);
    assert.equal(data.suggestions.find(x=>x.id===s.id).status,'pending');
    assert.equal(data.commitments.filter(c=>c.suggestionId===s.id).length,0);
  } finally { await pool().query('ALTER TABLE audit_events DROP CONSTRAINT test_audit_failure'); }
});
test('disabled AI does not process new content',async()=>{
  await updateSettings(a,{workspace:'Workspace A',ai:false,inactivity:30});
  const t=await createRecord(a,'timeline',{companyId:company.id,content:'We will send another proposal.',author:'Tester'});
  assert.equal(await analyzeTimeline(a,t.id),false);
  assert.equal((await readWorkspace(a)).suggestions.some(s=>s.sourceId===t.id),false);
  await updateSettings(a,{workspace:'Workspace A',ai:true,inactivity:30});
});
test('source references cannot attach a suggestion to a different company',async()=>{
  const other=await createRecord(a,'companies',{name:'Another customer'});
  await assert.rejects(createRecord(a,'suggestions',{companyId:other.id,sourceId:timeline.id,description:'Wrong company',confidence:0.6}),e=>e.code==='23503'||e.code==='23505');
});
test('SQL-looking names are stored as data, not executed',async()=>{
  const name="Robert'); DROP TABLE companies;--";
  const c=await createRecord(a,'companies',{name});
  assert.equal((await readWorkspace(a)).companies.find(x=>x.id===c.id).name,name);
});
test('import is atomic, does not overwrite, and reset replaces only the requested workspace',async()=>{
  await importWorkspace(a+'-import',seed());
  assert.equal((await readWorkspace(a+'-import')).companies.length,4);
  await assert.rejects(importWorkspace(a+'-import',seed()),/already exists/);
  await importWorkspace(a+'-import',seed(),{reset:true});
  assert.equal((await readWorkspace(a+'-import')).companies.length,4);
  assert.equal((await readWorkspace(a)).companies.some(c=>c.id===company.id),true);
  const broken=seed(); broken.contacts[0].companyId='does-not-exist';
  await assert.rejects(importWorkspace(a+'-bad',broken),e=>e.code==='23503');
  const {rowCount}=await pool().query('SELECT id FROM workspaces WHERE id=$1',[a+'-bad']);
  assert.equal(rowCount,0);
});
