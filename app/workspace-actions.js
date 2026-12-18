'use server';
import { revalidatePath } from 'next/cache';
import { headers,cookies } from 'next/headers';
import { auth } from '../lib/auth.js';
import { redirect } from 'next/navigation';
import { requireUser, requestContext, selectWorkspaceCookie } from '../lib/session.js';
import { createWorkspace, listWorkspaces, inviteMember, acceptInvitation, changeMember, revokeInvitation, AccessDenied, withMembership, sensitiveBudget, deleteForUser } from '../lib/access.js';
import { sendMail } from '../lib/mail.js';

const val=(f,k)=>String(f.get(k)||'').trim();
function errorMessage(error) {
  if(error instanceof AccessDenied) return error.message;
  if(error?.name==='ZodError') return 'Check the fields and try again.';
  if(error?.message==='A workspace must retain at least one administrator.') return error.message;
  return 'The request could not be completed. Check your permissions and try again.';
}
export async function newWorkspace(_state,form) {
  const user=await requireUser();
  let id;
  try { id=await createWorkspace(user.id,{name:val(form,'name'),loadDemo:form.get('demo')==='on'}); }
  catch(error) { return {error:errorMessage(error)}; }
  await selectWorkspaceCookie(id); revalidatePath('/','layout'); redirect('/');
}
export async function switchWorkspace(form) {
  const user=await requireUser();
  const id=val(form,'workspaceId');
  if(!(await listWorkspaces(user.id)).some(w=>w.id===id)) throw new AccessDenied();
  await selectWorkspaceCookie(id); revalidatePath('/','layout'); redirect('/');
}
export async function invite(_state,form) {
  const {user,workspaceId}=await requestContext();
  try {
    const invitation=await inviteMember(user.id,workspaceId,{email:val(form,'email'),role:val(form,'role')});
    const link=new URL('/join',process.env.BETTER_AUTH_URL); link.hash='token='+invitation.token;
    revalidatePath('/settings');
    if(process.env.AUTH_LOCAL_DEVELOPMENT==='true' && process.env.NODE_ENV!=='production') return {link:link.toString(),message:'Development invitation created. Share privately with the named recipient. No email was sent.'};
    await sendMail(invitation.email,'You are invited to Kinlo',`You have been invited to a Kinlo workspace. Sign in with this email address and accept the invitation: ${link}\nThis invitation expires in seven days.`);
    return {message:'Invitation sent. It expires in seven days.'};
  } catch(error) { return {error:errorMessage(error)}; }
}
export async function joinWorkspace(_state,form) {
  const user=await requireUser();
  let id;
  try {id=await acceptInvitation(user.id,val(form,'token'));}
  catch {return {error:'This invitation is invalid, expired, already used, revoked, or belongs to a different email address.'};}
  await selectWorkspaceCookie(id); revalidatePath('/','layout'); redirect('/');
}
export async function updateMember(_state,form) {
  const {user,workspaceId}=await requestContext();
  try {await changeMember(user.id,workspaceId,val(form,'userId'),val(form,'role'));}
  catch(error) {return {error:errorMessage(error)};}
  revalidatePath('/settings'); return {message:'Membership updated.'};
}
export async function removeWorkspace(_state,form) {
  const {user,workspaceId}=await requestContext();
  try {
    await withMembership(user.id,workspaceId,'admin',async()=>{});
    await sensitiveBudget(user.id);
    const password=String(form.get('password')||'');
    if(password.length<12||password.length>128) throw new AccessDenied();
    const result=await auth().api.verifyPassword({headers:await headers(),body:{password}});
    if(!result.status) throw new AccessDenied();
    await deleteForUser(user.id,workspaceId,val(form,'confirmation'));
  } catch {return {error:'Deletion refused. Check your password, exact workspace name, admin permission, and retry budget.'};}
  (await cookies()).delete('relay-workspace');
  revalidatePath('/','layout');redirect('/onboarding');
}
export async function cancelInvitation(_state,form) {
  const {user,workspaceId}=await requestContext();
  try {await revokeInvitation(user.id,workspaceId,val(form,'id'));}
  catch(error) {return {error:errorMessage(error)};}
  revalidatePath('/settings'); return {message:'Invitation revoked.'};
}
