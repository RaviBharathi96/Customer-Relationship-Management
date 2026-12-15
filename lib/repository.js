import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { transaction } from './db.js';

const text = (max = 200) => z.string().trim().min(1).max(max);
const optionalText = (max = 200) => z.string().trim().max(max).default('');
const date = z.string().refine(s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s, 'Invalid date');
export const stages = ['Lead','Qualified','Proposal','Negotiation','Won','Lost'];
export const schemas = {
  companies: z.object({ name:text(), industry:optionalText(), website:optionalText(500), status:z.enum(['Lead','Active customer','Inactive','Former customer']).default('Lead'), owner:text().default('Unassigned'), initials:optionalText(4), color:z.enum(['lavender','peach','mint','blue']).default('lavender'), tags:optionalText(1000) }),
  contacts: z.object({ companyId:text().nullable().default(null), name:text(), email:z.email().max(320), title:optionalText() }),
  timeline: z.object({companyId:text(), type:z.enum(['Note','Meeting','Email']).default('Note'), author:text(), content:text(20000), date:z.iso.datetime().optional(), analyzed:z.boolean().default(false)}),
  commitments: z.object({companyId:text(), description:text(4000), owner:text().default('Unassigned'), due:date.nullable().default(null), status:z.enum(['open','completed','canceled']).default('open'), sourceId:text().nullable().default(null), suggestionId:text().nullable().default(null)}),
  deals: z.object({companyId:text(), title:text(), value:z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).nullable().default(null), stage:z.enum(stages).default('Lead')}),
  goals: z.object({companyId:text(), title:text(), status:z.enum(['Active','Achieved','Paused','Canceled']).default('Active')}),
  suggestions: z.object({companyId:text(), sourceId:text(), description:text(4000), confidence:z.number().min(0).max(1), status:z.literal('pending').default('pending')})
};
const tables = {companies:'companies', contacts:'contacts', timeline:'timeline_items', commitments:'commitments', deals:'deals', goals:'goals', suggestions:'ai_suggestions'};
const column = key => key === 'date' ? 'occurred_at' : key.replace(/[A-Z]/g, x=>'_'+x.toLowerCase());
function row(raw) { return Object.fromEntries(Object.entries(raw).map(([k,v])=>[k==='occurred_at'?'date':k.replace(/_([a-z])/g,(_,c)=>c.toUpperCase()),v instanceof Date?v.toISOString():v])); }

// Only the hardcoded table map and validated schema keys become SQL identifiers.
export async function insertRecord(client, workspaceId, kind, input, recordId = randomUUID()) {
  if (!Object.hasOwn(schemas, kind)) throw new Error('Unknown record type');
  const parsed = schemas[kind].parse(input);
  const fields = Object.keys(parsed);
  const values = [workspaceId, recordId, ...fields.map(k=>parsed[k])];
  const result = await client.query(`INSERT INTO ${tables[kind]} (workspace_id,id,${fields.map(column).join(',')}) VALUES (${values.map((_,i)=>'$'+(i+1)).join(',')}) RETURNING *`, values);
  return row(result.rows[0]);
}
const execute=(db,work,options)=>db?work(db):transaction(work,options);
export async function createRecord(workspaceId, kind, input, db) {
  return execute(db,client=>insertRecord(client,workspaceId,kind,input));
}
const editable = {
  companies: schemas.companies.pick({name:true,industry:true,website:true,status:true,tags:true,initials:true}),
  contacts: schemas.contacts,
};

export async function updateRelationship(workspaceId, kind, id, input, db) {
  if (!Object.hasOwn(editable,kind)) throw new Error('Unknown relationship type');
  const values = editable[kind].parse(input);
  const fields = Object.keys(values);
  const {rowCount} = await db.query(`UPDATE ${tables[kind]} SET ${fields.map((key,i)=>`${column(key)}=$${i+3}`).join(',')} WHERE workspace_id=$1 AND id=$2 AND archived_at IS NULL`,[workspaceId,text().parse(id),...Object.values(values)]);
  return rowCount === 1;
}

export async function setRelationshipArchived(workspaceId, kind, id, archive, db) {
  if (!Object.hasOwn(editable,kind)) throw new Error('Unknown relationship type');
  const {rowCount} = await db.query(`UPDATE ${tables[kind]} SET archived_at=CASE WHEN $3 THEN now() ELSE NULL END WHERE workspace_id=$1 AND id=$2 AND (archived_at IS NULL)=$3`,[workspaceId,text().parse(id),z.boolean().parse(archive)]);
  return rowCount === 1;
}

export async function readWorkspace(workspaceId, db) {
  return execute(db,async client=>{
    const {rows:[workspace]}=await client.query('SELECT * FROM workspaces WHERE id=$1',[workspaceId]);
    if(!workspace) throw new Error('Workspace not found. Run npm run db:seed for the local demo.');
    const data={};
    for(const [kind,table] of Object.entries(tables)) {
      const result=await client.query(`SELECT * FROM ${table} WHERE workspace_id=$1 ORDER BY created_at, id`,[workspaceId]);
      data[kind]=result.rows.map(row);
    }
    data.settings={workspace:workspace.name,ai:workspace.ai_enabled,inactivity:workspace.inactivity_days};
    return data;
  }, {readOnly:true});
}
export async function analyzeTimeline(workspaceId, itemId, db) {
  return execute(db,async client=>{
    // Lock workspace first so an AI disable and an analysis have a defined order.
    const {rows:[w]}=await client.query('SELECT ai_enabled FROM workspaces WHERE id=$1 FOR UPDATE',[workspaceId]);
    if(!w?.ai_enabled) return false;
    const {rows:[item]}=await client.query('SELECT * FROM timeline_items WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[workspaceId,itemId]);
    if(!item) return false;
    const sentence=item.content.split(/[.!?\n]/).find(x=>/\b(will|send|follow up|share|prepare|schedule)\b/i.test(x));
    if(sentence) {
      const suggestion=schemas.suggestions.parse({companyId:item.company_id,sourceId:item.id,description:sentence.trim().slice(0,4000),confidence:0.65});
      await client.query(`INSERT INTO ai_suggestions (workspace_id,id,company_id,source_id,description,confidence) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (workspace_id,source_id) DO NOTHING`,[workspaceId,randomUUID(),suggestion.companyId,suggestion.sourceId,suggestion.description,suggestion.confidence]);
    }
    await client.query('UPDATE timeline_items SET analyzed=true WHERE workspace_id=$1 AND id=$2',[workspaceId,itemId]);
    return true;
  });
}
export async function reviewSuggestion(workspaceId, suggestionId, input, actor, db) {
  const data=z.object({decision:z.enum(['approve','reject']),description:text(4000).optional(),due:date.nullable().default(null)}).parse(input);
  text().parse(actor);
  if(data.decision==='approve' && !data.description) throw new Error('A description is required');
  return execute(db,async client=>{
    const {rows:[s]}=await client.query('SELECT * FROM ai_suggestions WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[workspaceId,suggestionId]);
    if(!s || s.status!=='pending') return false;
    if(data.decision==='approve') {
      await insertRecord(client,workspaceId,'commitments',{companyId:s.company_id,description:data.description,due:data.due,sourceId:s.source_id,suggestionId:s.id});
    }
    await client.query('UPDATE ai_suggestions SET status=$3,reviewer=$4,reviewed_at=now() WHERE workspace_id=$1 AND id=$2',[workspaceId,suggestionId,data.decision==='approve'?'approved':'rejected',actor]);
    await client.query('INSERT INTO audit_events (workspace_id,actor,action,target_id) VALUES ($1,$2,$3,$4)',[workspaceId,actor,'suggestion.'+data.decision,suggestionId]);
    return true;
  });
}
export async function toggleCommitment(workspaceId, recordId, db) {
  await execute(db,c=>c.query(`UPDATE commitments SET status=CASE WHEN status='open' THEN 'completed' ELSE 'open' END WHERE workspace_id=$1 AND id=$2`,[workspaceId,recordId]));
}
export async function updateDealStage(workspaceId, recordId, stage, db) {
  z.enum(stages).parse(stage);
  await execute(db,c=>c.query('UPDATE deals SET stage=$3 WHERE workspace_id=$1 AND id=$2',[workspaceId,recordId,stage]));
}
export async function updateSettings(workspaceId, input, db) {
  const d=z.object({workspace:text(),ai:z.boolean(),inactivity:z.number().int().min(1).max(365)}).parse(input);
  await execute(db,c=>c.query('UPDATE workspaces SET name=$2,ai_enabled=$3,inactivity_days=$4 WHERE id=$1',[workspaceId,d.workspace,d.ai,d.inactivity]));
}
export async function importWorkspace(workspaceId, data, {reset=false}={}) {
  return transaction(async client=>{
    // Serialize simultaneous seeds/resets without relying on a process-local lock.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[workspaceId]);
    const {rowCount}=await client.query('SELECT id FROM workspaces WHERE id=$1 FOR UPDATE',[workspaceId]);
    if(rowCount && !reset) throw new Error('Workspace already exists. Import refused to prevent overwriting data.');
    if(rowCount) await client.query('DELETE FROM workspaces WHERE id=$1',[workspaceId]);
    await client.query('INSERT INTO workspaces (id,name,ai_enabled,inactivity_days) VALUES ($1,$2,$3,$4)',[workspaceId,text().parse(data.settings.workspace),z.boolean().parse(data.settings.ai),z.number().int().min(1).max(365).parse(data.settings.inactivity)]);
    for(const kind of ['companies','contacts','timeline','suggestions','commitments','deals','goals']) {
      for(const item of data[kind]||[]) {
        const normalized={...item};
        if(kind==='contacts'&&!normalized.companyId) normalized.companyId=null;
        if(kind==='commitments'&&!normalized.due) normalized.due=null;
        if(kind==='deals'&&!normalized.value) normalized.value=null;
        // Legacy reviewed records need their complete review metadata preserved.
        if(kind==='suggestions') normalized.status='pending';
        await insertRecord(client,workspaceId,kind,normalized,text().parse(item.id));
        if(kind==='suggestions' && item.status!=='pending') {
          z.enum(['approved','rejected']).parse(item.status);
          const reviewedAt=z.iso.datetime().parse(item.reviewedAt);
          await client.query('UPDATE ai_suggestions SET status=$3,reviewer=$4,reviewed_at=$5 WHERE workspace_id=$1 AND id=$2',[workspaceId,item.id,item.status,text().parse(item.reviewer),reviewedAt]);
        }
      }
    }
  });
}
