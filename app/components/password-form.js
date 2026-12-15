'use client';
import { useEffect, useState } from 'react';
import { createAuthClient } from 'better-auth/react';
import Link from 'next/link';
import BrandLogo from './brand-logo.js';
const client=createAuthClient();
export default function PasswordForm({reset=false,local=false}) {
  const [token,setToken]=useState(''),[pending,setPending]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  useEffect(()=>{
    if(reset) {
      const value=new URLSearchParams(window.location.search).get('token');
      if(value) {setToken(value);window.history.replaceState(null,'','/reset-password');}
    }
  },[reset]);
  async function submit(event) {
    event.preventDefault();setPending(true);setError('');setMessage('');
    const form=new FormData(event.currentTarget);
    try {
      const result=reset?await client.resetPassword({token,newPassword:String(form.get('password'))}):await client.requestPasswordReset({email:String(form.get('email')).trim().toLowerCase(),redirectTo:'/reset-password'});
      if(result.error) {setError('Unable to complete the request. Check your details or request a new reset link.');return;}
      setMessage(reset?'Password updated. Your previous sessions have been revoked. Sign in with your new password.':'If an account exists for this address, a password reset email will be sent.');
    } catch {setError('Request could not be completed. Try again later.');}
    finally {setPending(false);}
  }
  return <div className="auth-page"><Link href="/login" className="auth-logo" aria-label="Kinlo sign in"><BrandLogo/></Link><div className="card form-card auth-card"><h1>{reset?'Choose a new password':'Reset your password'}</h1>{local?<p>Password recovery email is unavailable in local development. Configure verified SMTP to test account recovery.</p>:<form className="stack" onSubmit={submit}>{reset?<label>New password<input type="password" name="password" required minLength={12} maxLength={128} autoComplete="new-password"/></label>:<label>Email<input type="email" name="email" required autoComplete="email"/></label>}{error&&<p className="form-error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}<button className="button primary" disabled={pending||(reset&&!token)}>{pending?'Please wait…':reset?'Update password':'Request reset link'}</button></form>}<p><Link className="text-link" href="/login">Back to sign in</Link></p></div></div>;
}
