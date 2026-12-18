import { NextResponse } from 'next/server';
import { trustedProxy,requestCsp } from './lib/proxy-security.js';
export function proxy(request) {
 if(process.env.NODE_ENV!=='production'||request.nextUrl.pathname==='/api/health') return NextResponse.next();
 if(!trustedProxy(request.headers)) return new NextResponse('Untrusted ingress.',{status:403});
 const headers=new Headers(request.headers);
 // Caddy overwrites the source header. Never use caller-supplied forwarding chains.
 headers.set('x-forwarded-for',headers.get('x-kinlo-client-ip'));
 headers.delete('x-real-ip');headers.delete('cf-connecting-ip');headers.delete('x-kinlo-proxy-token');
 const {nonce,csp}=requestCsp();
 headers.set('x-nonce',nonce);headers.set('Content-Security-Policy',csp);
 const response=NextResponse.next({request:{headers}});
 response.headers.set('Content-Security-Policy',csp);
 response.headers.set('Strict-Transport-Security','max-age=31536000');
 response.headers.set('Referrer-Policy','no-referrer');
 return response;
}
