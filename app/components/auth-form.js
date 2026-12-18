'use client';
import { useState } from 'react';
import { createAuthClient } from 'better-auth/react';
import Link from 'next/link';
import BrandLogo from './brand-logo.js';
const client=createAuthClient();
export function SignOut() {
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  return <><button className="link-button" disabled={pending} onClick={async()=>{
    setPending(true);
    try {const result=await client.signOut();if(result.error) throw new Error();window.location.replace('/login');}
    catch {setError('Sign out failed. Try again.');setPending(false);}
  }}>{pending?'Signing out…':'Sign out'}</button>{error&&<small role="alert">{error}</small>}</>;
}
export default function AuthForm({signup=false,local=false,verificationFailed=false}) {
  const [pending,setPending]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  async function submit(event) {
    event.preventDefault();setPending(true);setMessage('');setError('');
    const form=new FormData(event.currentTarget);
    const body={email:String(form.get('email')).trim().toLowerCase(),password:String(form.get('password'))};
    try {
      const result=signup?await client.signUp.email({...body,name:String(form.get('name')).trim(),...(!local?{callbackURL:'/login'}:{})}):await client.signIn.email(body);
      if(result.error) {setError(signup?'Unable to create an account. Check your details, or sign in if you already registered.':'Unable to sign in. Check your credentials and verify your email if required.');return;}
      if(signup&&!local) {setMessage('Check your email to verify your account, then sign in.');return;}
      window.location.replace('/onboarding');
    } catch {setError('Unable to reach the server. Please try again.');}
    finally {setPending(false);}
  }
  return <div className="auth-page"><Link href="/login" className="auth-logo" aria-label="Kinlo sign in"><BrandLogo/></Link><div className="card form-card auth-card"><div className="eyebrow">RELATIONSHIPS, REMEMBERED</div><h1>{signup?'Create your account':'Welcome back'}</h1><p>{signup?'Start with your account, then create or join a workspace.':'Sign in to your Kinlo workspace.'}</p>{local&&<div className="notice">Local development: email verification is disabled. Use fictional data only.</div>}{verificationFailed&&<div className="notice" role="status">This verification link is invalid or expired. Request a new link below.</div>}<form onSubmit={submit} className="stack">{signup&&<label>Your name<input name="name" required maxLength={200} autoComplete="name"/></label>}<label>Email<input type="email" name="email" required maxLength={320} autoComplete="email"/></label><label>Password<input type="password" name="password" required minLength={12} maxLength={128} autoComplete={signup?'new-password':'current-password'}/></label>{signup&&<small className="muted">Use a unique password of at least 12 characters.</small>}{error&&<p className="form-error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}<button className="button primary" disabled={pending}>{pending?'Please wait…':signup?'Create account':'Sign in'}</button></form><p>{signup?'Already have an account?':'New to Kinlo?'} <Link className="text-link" href={signup?'/login':'/signup'}>{signup?'Sign in':'Create an account'}</Link></p>{!local&&<div className="stack"><Link className="text-link" href="/resend-verification">Resend verification email</Link>{!signup&&<Link className="text-link" href="/forgot-password">Forgot your password?</Link>}</div>}</div></div>;
}
