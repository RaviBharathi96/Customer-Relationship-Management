import { timingSafeEqual,randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
export function trustedProxy(headers,env=process.env) {
 const secret=env.KINLO_PROXY_TOKEN,provided=headers.get('x-kinlo-proxy-token')||'';
 if(!secret||secret.length<48||Buffer.byteLength(provided)!==Buffer.byteLength(secret)||!timingSafeEqual(Buffer.from(provided),Buffer.from(secret))) return false;
 const host=new URL(env.BETTER_AUTH_URL).host;
 return headers.get('x-forwarded-host')===host&&headers.get('x-forwarded-proto')==='https'&&isIP(headers.get('x-kinlo-client-ip')||'')!==0;
}
export function requestCsp() {
 const nonce=randomBytes(18).toString('base64');
 const csp=`default-src 'self'; script-src 'self' 'nonce-${nonce}' 'strict-dynamic'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests`;
 return {nonce,csp};
}
