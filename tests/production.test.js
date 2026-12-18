import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateProductionConfig } from '../lib/production-config.js';
import { trustedProxy,requestCsp } from '../lib/proxy-security.js';
const valid={NODE_ENV:'production',DATABASE_URL:'postgresql://runtime:secret@db.example.test/kinlo?sslmode=verify-full',AUTH_DATABASE_URL:'postgresql://auth:secret@db.example.test/kinlo?sslmode=verify-full',BETTER_AUTH_URL:'https://crm.example.test',BETTER_AUTH_SECRET:'7'.repeat(64),KINLO_PROXY_TOKEN:'8'.repeat(64),AUTH_LOCAL_DEVELOPMENT:'false',SMTP_URL:'smtps://user:password@smtp.example.test:465',MAIL_FROM:'Kinlo <mail@example.test>'};
test('production rejects incomplete/unsafe config and any privileged credentials in the app',()=>{
 assert.doesNotThrow(()=>validateProductionConfig(valid));
 for(const change of [{AUTH_LOCAL_DEVELOPMENT:'true'},{BETTER_AUTH_URL:'http://crm.example.test'},{BETTER_AUTH_SECRET:'replace-me'},{KINLO_PROXY_TOKEN:''},{SMTP_URL:''},{SMTP_URL:'smtp://user:pw@smtp.example.test'},{DATABASE_URL:'postgresql://runtime:pw@db.example.test/kinlo'},{AUTH_DATABASE_URL:valid.DATABASE_URL},{MIGRATION_DATABASE_URL:'secret'},{PROVISION_DATABASE_URL:'secret'},{BACKUP_DATABASE_URL:'secret'},{RELAY_LOCAL_DEMO:'true'}]) assert.throws(()=>validateProductionConfig({...valid,...change}));
});
test('only a canonical, token-authenticated TLS ingress with a valid client IP is trusted',()=>{
 const headers=new Headers({'x-kinlo-proxy-token':valid.KINLO_PROXY_TOKEN,'x-forwarded-host':'crm.example.test','x-forwarded-proto':'https','x-kinlo-client-ip':'192.0.2.1'});
 assert.equal(trustedProxy(headers,valid),true);
 for(const [key,value] of [['x-kinlo-proxy-token','wrong'],['x-kinlo-proxy-token','é'.repeat(64)],['x-forwarded-host','evil.example'],['x-forwarded-proto','http'],['x-kinlo-client-ip','spoof, 192.0.2.1']]) {
  const altered=new Headers(headers);altered.set(key,value);assert.equal(trustedProxy(altered,valid),false);
 }
 assert.equal(trustedProxy(new Headers(),valid),false);
});
test('production CSP uses a fresh script nonce and blocks framing, objects and foreign forms',()=>{
 const a=requestCsp(),b=requestCsp();assert.notEqual(a.nonce,b.nonce);
 assert.ok(a.csp.includes("'nonce-"+a.nonce+"'"));
 for(const directive of ["frame-ancestors 'none'","object-src 'none'","form-action 'self'","base-uri 'self'"]) assert.ok(a.csp.includes(directive));
});
