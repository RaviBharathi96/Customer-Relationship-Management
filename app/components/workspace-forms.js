'use client';
import { useActionState, useEffect, useState } from 'react';
import { newWorkspace, invite, joinWorkspace, updateMember, cancelInvitation, removeWorkspace } from '../workspace-actions.js';

function Status({state}) {return <>{state?.error&&<p role="alert" className="form-error">{state.error}</p>}{state?.message&&<p role="status">{state.message}</p>}{state?.link&&<label>Private development invitation link<input readOnly value={state.link} onFocus={e=>e.target.select()}/></label>}</>;}
export function NewWorkspaceForm() {
  const [state,action,pending]=useActionState(newWorkspace,null);
  return <form action={action} className="stack"><label>Workspace name<input name="name" required maxLength={200} placeholder="e.g. North Studio"/></label><label className="checkbox"><input type="checkbox" name="demo"/> Include fictional sample data</label><Status state={state}/><button className="button primary" disabled={pending}>{pending?'Creating…':'Create workspace'}</button></form>;
}
export function InviteForm() {
  const [state,action,pending]=useActionState(invite,null);
  return <form action={action} className="stack"><label>Invite by email<input name="email" type="email" required maxLength={320}/></label><label>Role<select name="role" aria-label="Invitation role" defaultValue="member"><option value="member">Member — edit records and review AI</option><option value="viewer">Viewer — read only</option><option value="admin">Admin — full workspace access</option></select></label><Status state={state}/><button className="button primary" disabled={pending}>{pending?'Creating invitation…':'Invite member'}</button></form>;
}
export function JoinForm() {
  const [token,setToken]=useState('');
  const [state,action,pending]=useActionState(joinWorkspace,null);
  useEffect(()=>{const value=new URLSearchParams(window.location.hash.slice(1)).get('token');if(value) {setToken(value);window.history.replaceState(null,'','/join');}},[]);
  return <form action={action} className="stack"><label>Invitation token<input name="token" value={token} onChange={e=>setToken(e.target.value)} required autoComplete="off"/></label><Status state={state}/><button className="button primary" disabled={pending}>{pending?'Joining…':'Accept invitation'}</button></form>;
}
export function MemberForm({member}) {
  const [state,action,pending]=useActionState(updateMember,null);
  return <form action={action} className="stack"><input type="hidden" name="userId" value={member.id}/><div className="inline"><select name="role" defaultValue={member.role} aria-label={'Role for '+member.email}><option value="admin">Admin</option><option value="member">Member</option><option value="viewer">Viewer</option><option value="remove">Remove from workspace</option></select><button className="button secondary" disabled={pending}>Update membership</button></div><Status state={state}/></form>;
}
export function DeleteWorkspaceForm({workspaceName}) {
  const [state,action,pending]=useActionState(removeWorkspace,null);
  return <form action={action} className="stack"><p>This permanently removes this workspace’s CRM records, invitations and memberships. Backups expire separately under the retention policy. Your account and other workspaces remain.</p><label>Type the exact workspace name: {workspaceName}<input name="confirmation" required autoComplete="off"/></label><label>Confirm your current password<input type="password" name="password" required minLength={12} maxLength={128} autoComplete="current-password"/></label><Status state={state}/><button className="button secondary" disabled={pending}>{pending?'Deleting…':'Permanently delete workspace'}</button></form>;
}
export function RevokeForm({id}) {
  const [state,action,pending]=useActionState(cancelInvitation,null);
  return <form action={action}><input type="hidden" name="id" value={id}/><button className="button secondary" disabled={pending}>Revoke invitation</button><Status state={state}/></form>;
}
