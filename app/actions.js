'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requestContext } from '../lib/session.js';
import { createForUser, analyzeForUser, reviewForUser, completeForUser, moveForUser, settingsForUser, updateRelationshipForUser, archiveRelationshipForUser } from '../lib/access.js';

const val=(form,key)=>String(form.get(key)||'').trim();
const invalidate=()=>revalidatePath('/', 'layout');
export async function addCompany(form) {
  const {user,workspaceId}=await requestContext();
  const name=val(form,'name');
  const company=await createForUser(user.id,workspaceId,'companies',{name,industry:val(form,'industry'),website:val(form,'website'),status:val(form,'status')||'Lead',owner:user.name,initials:name.split(' ').map(x=>x[0]).join('').slice(0,2).toUpperCase(),tags:val(form,'tags')});
  invalidate(); redirect('/customers/'+company.id);
}
export async function addContact(form) {
  const {user,workspaceId}=await requestContext();
  await createForUser(user.id,workspaceId,'contacts',{companyId:val(form,'companyId')||null,name:val(form,'name'),email:val(form,'email'),title:val(form,'title')}); invalidate();
}
export async function editCustomer(form) {
  const {user,workspaceId}=await requestContext();
  const name=val(form,'name');
  await updateRelationshipForUser(user.id,workspaceId,'companies',val(form,'id'),{name,industry:val(form,'industry'),website:val(form,'website'),status:val(form,'status'),tags:val(form,'tags'),initials:name.split(' ').map(x=>x[0]).join('').slice(0,2).toUpperCase()});
  invalidate();
}
export async function editContact(form) {
  const {user,workspaceId}=await requestContext();
  await updateRelationshipForUser(user.id,workspaceId,'contacts',val(form,'id'),{name:val(form,'name'),email:val(form,'email'),title:val(form,'title'),companyId:val(form,'companyId')||null});
  invalidate();
}
export async function archiveRelationship(form) {
  const {user,workspaceId}=await requestContext();
  const kind=val(form,'kind'), action=val(form,'decision');
  if (!['archive','restore'].includes(action)) throw new Error('Unknown archive action');
  await archiveRelationshipForUser(user.id,workspaceId,kind,val(form,'id'),action==='archive');
  invalidate();
}
export async function addTimeline(form) {
  const {user,workspaceId}=await requestContext();
  await createForUser(user.id,workspaceId,'timeline',{companyId:val(form,'companyId'),content:val(form,'content'),type:val(form,'type')||'Note',author:user.name}); invalidate();
}
export async function analyze(form) {
  const {user,workspaceId}=await requestContext();
  await analyzeForUser(user.id,workspaceId,val(form,'id')); invalidate();
}
export async function review(form) {
  const {user,workspaceId}=await requestContext();
  const decision=val(form,'decision');
  await reviewForUser(user.id,workspaceId,val(form,'id'),{decision,...(decision==='approve'?{description:val(form,'description'),due:val(form,'due')||null}:{})}); invalidate();
}
export async function complete(form) {
  const {user,workspaceId}=await requestContext();
  await completeForUser(user.id,workspaceId,val(form,'id')); invalidate();
}
export async function addCommitment(form) {
  const {user,workspaceId}=await requestContext();
  await createForUser(user.id,workspaceId,'commitments',{companyId:val(form,'companyId'),description:val(form,'description'),due:val(form,'due')||null,owner:user.name}); invalidate();
}
export async function addDeal(form) {
  const {user,workspaceId}=await requestContext();
  await createForUser(user.id,workspaceId,'deals',{title:val(form,'title'),companyId:val(form,'companyId'),value:val(form,'value')||null,stage:val(form,'stage')||'Lead'}); invalidate();
}
export async function moveDeal(form) {
  const {user,workspaceId}=await requestContext();
  await moveForUser(user.id,workspaceId,val(form,'id'),val(form,'stage')); invalidate();
}
export async function addGoal(form) {
  const {user,workspaceId}=await requestContext();
  await createForUser(user.id,workspaceId,'goals',{companyId:val(form,'companyId'),title:val(form,'title')}); invalidate();
}
export async function settings(form) {
  const {user,workspaceId}=await requestContext();
  await settingsForUser(user.id,workspaceId,{ai:form.get('ai')==='on',inactivity:Number(val(form,'inactivity')),workspace:val(form,'workspace')}); invalidate();
}
