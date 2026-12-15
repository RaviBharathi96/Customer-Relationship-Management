import assert from 'node:assert/strict';
import { test } from 'node:test';
import { customersNeedingFollowUp } from '../lib/follow-ups.js';

const now=new Date('2026-09-24T12:00:00Z');
const company=(id,createdAt='2026-09-01T12:00:00Z',extra={})=>({id,name:id,createdAt,status:'Active customer',...extra});
const entry=(companyId,date)=>({companyId,date});

test('uses latest contact, skips new and archived relationships, and orders oldest first',()=>{
  const data={settings:{inactivity:3},companies:[
    company('exact-cutoff'),company('never-contacted'),company('recently-contacted'),
    company('new','2026-09-23T12:00:00Z'),company('archived',undefined,{archivedAt:'2026-09-10T12:00:00Z'}),
    company('inactive',undefined,{status:'Inactive'}),company('former',undefined,{status:'Former customer'}),
  ],timeline:[
    entry('recently-contacted','2026-09-23T12:00:00.000Z'),entry('recently-contacted','2026-09-10T12:00:00.000Z'),
    entry('exact-cutoff','2026-09-21T12:00:00.000Z'),
  ]};
  const rows=customersNeedingFollowUp(data,now);
  assert.deepEqual(rows.map(r=>[r.customer.id,r.lastContactAt]),[
    ['never-contacted',null],['exact-cutoff','2026-09-21T12:00:00.000Z'],
  ]);
});
