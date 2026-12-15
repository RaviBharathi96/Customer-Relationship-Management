import Link from 'next/link';
import BrandLogo from '../components/brand-logo.js';
import { requireUser } from '../../lib/session.js';
import { JoinForm } from '../components/workspace-forms.js';
export const dynamic='force-dynamic';
export default async function Join() {
  const user=await requireUser();
  return <div className="auth-page"><Link href="/onboarding" className="auth-logo" aria-label="Kinlo workspaces"><BrandLogo/></Link><div className="card form-card auth-card"><div className="eyebrow">BETTER TOGETHER</div><h1>Join a workspace</h1><p>Signed in as {user.email}. The invitation must be addressed to this email. If you were redirected to sign in, reopen your private invitation link now.</p><JoinForm/><p><Link href="/onboarding" className="text-link">Your workspaces</Link></p></div></div>;
}
