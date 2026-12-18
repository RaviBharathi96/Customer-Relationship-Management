'use client';

import { useState } from 'react';
import { createAuthClient } from 'better-auth/react';
import Link from 'next/link';
import BrandLogo from './brand-logo.js';

const client = createAuthClient();

export default function ResendVerificationForm() {
  const [pending,setPending] = useState(false);
  const [message,setMessage] = useState('');
  const [error,setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get('email')).trim().toLowerCase();
    setPending(true);
    setMessage('');
    setError('');
    try {
      const { error:responseError } = await client.sendVerificationEmail({email,callbackURL:'/login'});
      if (responseError?.status === 429) {
        setError('Too many requests. Wait a few minutes and try again.');
        return;
      }
      setMessage('If an account needs verification at that address, check your inbox and spam folder for a new link.');
    } catch {
      setError('Unable to reach the server. Please try again.');
    } finally { setPending(false); }
  }

  return <div className="auth-page">
    <Link href="/login" className="auth-logo" aria-label="Kinlo sign in"><BrandLogo/></Link>
    <div className="card form-card auth-card">
      <h1>Resend verification email</h1>
      <p>Use the email address you registered with. Links expire after one hour.</p>
      <form onSubmit={submit} className="stack">
        <label>Email<input type="email" name="email" required maxLength={320} autoComplete="email"/></label>
        <button className="button primary" disabled={pending}>{pending?'Sending…':'Send verification link'}</button>
        {message&&<p role="status">{message}</p>}
        {error&&<p className="form-error" role="alert">{error}</p>}
      </form>
      <p><Link className="text-link" href="/login">Back to sign in</Link></p>
    </div>
  </div>;
}
