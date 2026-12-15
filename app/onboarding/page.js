import Link from 'next/link';
import BrandLogo from '../components/brand-logo.js';
import { requireUser } from '../../lib/session.js';
import { listWorkspaces } from '../../lib/access.js';
import { switchWorkspace } from '../workspace-actions.js';
import { NewWorkspaceForm } from '../components/workspace-forms.js';
import { SignOut } from '../components/auth-form.js';
export const dynamic='force-dynamic';
export default async function Onboarding() {
  const user=await requireUser(),workspaces=await listWorkspaces(user.id);
  return <div className="auth-page"><Link href="/onboarding" className="auth-logo" aria-label="Kinlo workspaces"><BrandLogo/></Link><div className="card form-card auth-card"><div className="eyebrow">YOUR WORKSPACE</div><h1>Hello, {user.name.split(' ')[0]}</h1><p>Signed in as {user.email}. <SignOut/></p>{workspaces.length>0&&<><h2>Continue to a workspace</h2><form action={switchWorkspace} className="stack"><label>Workspace<select name="workspaceId">{workspaces.map(w=><option key={w.id} value={w.id}>{w.name} · {w.role}</option>)}</select></label><button className="button primary">Open workspace</button></form></>}<h2>Create a new workspace</h2><p>You’ll be its administrator. Gmail is optional; you can start with manual conversations.</p><NewWorkspaceForm/><p>Already invited? <Link href="/join" className="text-link">Accept an invitation</Link></p></div></div>;
}
