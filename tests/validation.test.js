import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schemas } from '../lib/repository.js';

test('validates inputs without truncating or inventing missing values',()=>{
  assert.equal(schemas.companies.parse({name:' Test '}).name,'Test');
  assert.throws(()=>schemas.companies.parse({name:''}));
  assert.throws(()=>schemas.companies.parse({name:'a'.repeat(201)}));
  assert.throws(()=>schemas.contacts.parse({name:'Person',email:'not-an-email'}));
  assert.throws(()=>schemas.deals.parse({companyId:'c',title:'Deal',value:'-1'}));
  assert.throws(()=>schemas.deals.parse({companyId:'c',title:'Deal',stage:'Imaginary'}));
  assert.throws(()=>schemas.commitments.parse({companyId:'c',description:'Task',due:'2030-02-30'}));
  assert.throws(()=>schemas.commitments.parse({companyId:'c',description:'Task',status:'overdue'}));
  assert.equal(schemas.commitments.parse({companyId:'c',description:'Task'}).due,null);
});
test('rejects malformed mock AI suggestions',()=>{
  const good={companyId:'c',sourceId:'t',description:'Send proposal',confidence:0.65};
  assert.equal(schemas.suggestions.parse(good).status,'pending');
  for(const change of [{confidence:1.1},{confidence:-0.1},{confidence:'high'},{sourceId:''},{description:''},{status:'approved'}]) {
    assert.throws(()=>schemas.suggestions.parse({...good,...change}));
  }
});
