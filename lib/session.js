import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from './auth.js';
import { listWorkspaces, AccessDenied } from './access.js';

export async function requireUser() {
  // Query the backing session each request: no cross-request/session cookie cache.
  const session=await auth().api.getSession({headers:await headers(),query:{disableCookieCache:true}});
  if(!session) redirect('/login');
  if(process.env.AUTH_LOCAL_DEVELOPMENT!=='true' && !session.user.emailVerified) redirect('/login');
  return session.user;
}
export async function requestContext() {
  const user=await requireUser();
  const workspaces=await listWorkspaces(user.id);
  if(!workspaces.length) redirect('/onboarding');
  const selected=(await cookies()).get('relay-workspace')?.value;
  const workspace=selected?workspaces.find(w=>w.id===selected):workspaces[0];
  if(!workspace) throw new AccessDenied();
  return {user,workspaceId:workspace.id,role:workspace.role,workspaces};
}
export async function selectWorkspaceCookie(id) {
  (await cookies()).set('relay-workspace',id,{httpOnly:true,secure:new URL(process.env.BETTER_AUTH_URL).protocol==='https:',sameSite:'lax',path:'/',maxAge:60*60*24*30});
}
