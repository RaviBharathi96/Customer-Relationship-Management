import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { authPool } from './db.js';
import { sendMail } from './mail.js';
import { validateProductionConfig } from './production-config.js';

let instance;
export function auth() {
  if (instance) return instance;
  validateProductionConfig();
  const secret=process.env.BETTER_AUTH_SECRET;
  const baseURL=process.env.BETTER_AUTH_URL;
  if (!secret || secret.length<32 || !baseURL) throw new Error('Configure BETTER_AUTH_SECRET (32+ characters) and BETTER_AUTH_URL.');
  const local=process.env.AUTH_LOCAL_DEVELOPMENT==='true';
  const url=new URL(baseURL);
  const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(local && (!loopback || process.env.NODE_ENV==='production')) throw new Error('AUTH_LOCAL_DEVELOPMENT is allowed only on a loopback development server.');
  if(!local && (!process.env.SMTP_URL || !process.env.MAIL_FROM)) throw new Error('Verified email delivery is required. Configure SMTP_URL and MAIL_FROM.');
  if(process.env.NODE_ENV==='production' && url.protocol!=='https:') throw new Error('Production authentication requires HTTPS.');
  instance=betterAuth({
    appName:'Kinlo', baseURL, secret,
    database:authPool(),
    trustedOrigins:[url.origin],
    user:{modelName:'auth_users',deleteUser:{enabled:false},changeEmail:{enabled:false}},
    databaseHooks:{user:{create:{before:async user=>{
      const name=user.name.trim();
      if(!name || name.length>200) throw new APIError('BAD_REQUEST',{message:'Name must contain 1–200 characters.'});
      return {data:{...user,name,email:user.email.toLowerCase()}};
    }}}},
    session:{modelName:'auth_sessions',expiresIn:60*60*24*7,updateAge:60*60,cookieCache:{enabled:false}},
    account:{modelName:'auth_accounts'},
    verification:{modelName:'auth_verifications'},
    emailAndPassword:{
      enabled:true,minPasswordLength:12,maxPasswordLength:128,
      requireEmailVerification:!local,
      revokeSessionsOnPasswordReset:true,
      ...(local?{}:{sendResetPassword:async({user,url})=>{await sendMail(user.email,'Reset your Kinlo password',`Reset your password using this link: ${url}\nIf you did not request this, ignore this email.`);}}),
    },
    ...(local?{}:{emailVerification:{sendOnSignUp:true,autoSignInAfterVerification:false,expiresIn:60*60,sendVerificationEmail:async({user,url})=>{await sendMail(user.email,'Verify your Kinlo account',`Verify your email address: ${url}\nThis link expires in one hour. If you did not request this, ignore this email.`);}}}),
    rateLimit:{enabled:true,storage:'database',modelName:'auth_rate_limits',window:60,max:100,customRules:{'/sign-in/email':{window:60,max:10},'/sign-up/email':{window:60,max:5},'/request-password-reset':{window:60,max:3},'/send-verification-email':{window:300,max:3}}},
    advanced:{useSecureCookies:url.protocol==='https:',defaultCookieAttributes:{httpOnly:true,sameSite:'lax'},...(process.env.NODE_ENV==='production'?{ipAddress:{ipAddressHeaders:['x-kinlo-client-ip']}}:{})},
    logger:{disabled:true},
  });
  return instance;
}
