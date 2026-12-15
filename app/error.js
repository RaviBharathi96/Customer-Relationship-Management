'use client';
import Link from 'next/link';
export default function ErrorPage({reset}) {
  return <div className="auth-page"><div className="card form-card auth-card"><h1>Request not completed</h1><p>Your permissions may have changed, or a field may be invalid. No unauthorized changes have been saved.</p><div className="inline"><button className="button secondary" onClick={()=>reset()}>Try again</button><Link className="button primary" href="/onboarding">Choose a workspace</Link></div></div></div>;
}
