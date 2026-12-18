import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { SMTPServer } from 'smtp-server';
import { simpleParser } from 'mailparser';
import { pool, closeDatabase } from '../lib/db.js';
import { migrate } from '../scripts/migrate.js';
import { auth } from '../lib/auth.js';

const testURL=process.env.TEST_DATABASE_URL;
if(!testURL || !new URL(testURL).pathname.endsWith('_test') || new URL(testURL).pathname===new URL(process.env.DATABASE_URL||testURL).pathname) throw new Error('Unsafe test database');
process.env.DATABASE_URL=testURL;
process.env.AUTH_DATABASE_URL=process.env.TEST_AUTH_DATABASE_URL||testURL;
const base='http://127.0.0.1:3102';
// Isolate this run from surviving database rate-limit counters in earlier runs.
const testIp='2001:db8:'+randomBytes(2).toString('hex')+':'+randomBytes(2).toString('hex')+'::1';
const email='auth-'+randomUUID()+'@example.test';
const messages=[];
const smtp=new SMTPServer({authOptional:true,disabledCommands:['AUTH','STARTTLS'],logger:false,onData(stream,_session,callback){
  simpleParser(stream).then(mail=>{messages.push(mail);callback();},()=>callback(new Error('Test mailbox failed')));
}});
function cookieHeader(response) {return response.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ');}
async function request(path,body,cookie) {
  return auth().handler(new Request(new URL(path,base),{method:body?'POST':'GET',headers:{Origin:base,'x-forwarded-for':testIp,...(body?{'Content-Type':'application/json'}:{}),...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})}));
}
test('verified-email signup and password recovery work through SMTP and revoke previous sessions',async()=>{
  await new Promise(resolve=>smtp.listen(0,'127.0.0.1',resolve));
  process.env.BETTER_AUTH_URL=base;
  process.env.BETTER_AUTH_SECRET=randomBytes(32).toString('hex');
  process.env.AUTH_LOCAL_DEVELOPMENT='false';
  process.env.SMTP_URL='smtp://127.0.0.1:'+smtp.server.address().port;
  process.env.MAIL_FROM='Relay Test <relay@example.test>';
  const password='Unique-test-password-482!';
  try {
    await migrate();
    const signup=await request('/api/auth/sign-up/email',{name:'Verified Person',email,password,emailVerified:true,role:'admin'});
    assert.equal(signup.status,200);
    assert.equal((await signup.json()).user.emailVerified,false);
    const unverified=await request('/api/auth/sign-in/email',{email,password});
    assert.equal(unverified.status,403);
    assert.equal(messages.length,1);
    const unknown=await request('/api/auth/send-verification-email',{email:'unknown-'+randomUUID()+'@example.test',callbackURL:'/login'});
    assert.equal(unknown.status,200);
    assert.equal(messages.length,1);
    const resent=await request('/api/auth/send-verification-email',{email,callbackURL:'/login'});
    assert.equal(resent.status,200);
    assert.deepEqual(await resent.json(),await unknown.json());
    assert.equal(messages.length,2);
    const verification=messages[1].text.match(/https?:\/\/[^\s]+/)[0];
    const invalid=new URL(verification);
    invalid.searchParams.set('token','not-a-verification-token');
    const refused=await request(invalid);
    assert.equal(refused.status,302);
    assert.equal(new URL(refused.headers.get('location'),base).searchParams.get('error'),'INVALID_TOKEN');
    const verified=await request(verification);
    assert.equal(verified.status,302);
    assert.equal(new URL(verified.headers.get('location'),base).pathname,'/login');
    assert.ok(!cookieHeader(verified).includes('session_token'));
    const signedIn=await request('/api/auth/sign-in/email',{email,password});
    assert.equal(signedIn.status,200);
    const cookies=cookieHeader(signedIn);
    assert.ok(cookies.includes('session_token'));
    const session=await (await request('/api/auth/get-session',null,cookies)).json();
    assert.equal(session.user.emailVerified,true);
    assert.equal((await request('/api/auth/send-verification-email',{email,callbackURL:'/login'})).status,200);
    assert.equal((await request('/api/auth/send-verification-email',{email,callbackURL:'/login'})).status,429);
    assert.equal(messages.length,2);
    const reset=await request('/api/auth/request-password-reset',{email,redirectTo:base+'/reset-password'});
    assert.equal(reset.status,200);
    assert.equal(messages.length,3);
    const resetURL=messages[2].text.match(/https?:\/\/[^\s]+/)[0];
    const redirect=await request(resetURL);
    assert.equal(redirect.status,302);
    const token=new URL(redirect.headers.get('location'),base).searchParams.get('token');
    assert.ok(token);
    const newPassword='New-unique-test-password-852!';
    const changed=await request('/api/auth/reset-password',{token,newPassword});
    assert.equal(changed.status,200);
    assert.equal(await (await request('/api/auth/get-session',null,cookies)).json(),null);
    assert.equal((await request('/api/auth/sign-in/email',{email,password})).status,401);
    assert.equal((await request('/api/auth/sign-in/email',{email,password:newPassword})).status,200);
    assert.notEqual((await request('/api/auth/reset-password',{token,newPassword:'Reused-test-password-482!'})).status,200);
  } finally {
    await pool().query('DELETE FROM auth_users WHERE email=$1',[email]);
    await closeDatabase();
    await new Promise(resolve=>smtp.close(resolve));
  }
});
