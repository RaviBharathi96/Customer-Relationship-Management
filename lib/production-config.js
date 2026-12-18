// Pure configuration validation: usable by startup, auth and automated tests.
export function validateProductionConfig(env=process.env) {
 if(env.NODE_ENV!=='production') return;
 const required=['DATABASE_URL','AUTH_DATABASE_URL','BETTER_AUTH_URL','BETTER_AUTH_SECRET','SMTP_URL','MAIL_FROM','KINLO_PROXY_TOKEN'];
 for(const key of required) if(!env[key]) throw new Error(`Production requires ${key}.`);
 if(env.AUTH_LOCAL_DEVELOPMENT!=='false') throw new Error('Production requires AUTH_LOCAL_DEVELOPMENT=false.');
 if(env.RELAY_LOCAL_DEMO==='true') throw new Error('Legacy demo tools must be disabled in production.');
 if(env.MIGRATION_DATABASE_URL||env.PROVISION_DATABASE_URL||env.BACKUP_DATABASE_URL) throw new Error('Privileged operator/backup credentials must not be supplied to the web process.');
 const origin=new URL(env.BETTER_AUTH_URL);
 if(origin.protocol!=='https:'||['localhost','127.0.0.1','[::1]'].includes(origin.hostname)||origin.username||origin.password||origin.search||origin.hash||origin.pathname!=='/') throw new Error('Use a canonical public HTTPS origin.');
 for(const key of ['BETTER_AUTH_SECRET','KINLO_PROXY_TOKEN']) if(env[key].length<48||/replace|example|change.?me/i.test(env[key])) throw new Error(`Generate a unique random ${key} of at least 48 characters.`);
 const runtime=new URL(env.DATABASE_URL),auth=new URL(env.AUTH_DATABASE_URL);
 if(runtime.username===auth.username||runtime.pathname!==auth.pathname) throw new Error('Runtime and auth must use separate restricted logins to the same database.');
 for(const url of [runtime,auth]) if(url.searchParams.get('sslmode')!=='verify-full') throw new Error('Production database URLs require sslmode=verify-full with a trusted CA.');
 const smtp=new URL(env.SMTP_URL);
 if(!['smtps:','smtp:'].includes(smtp.protocol)||!smtp.username||!smtp.password) throw new Error('Authenticated SMTP is required.');
 if(smtp.protocol==='smtp:'&&smtp.searchParams.get('requireTLS')!=='true') throw new Error('SMTP must use implicit TLS or requireTLS=true.');
 if(smtp.searchParams.get('rejectUnauthorized')==='false'||smtp.searchParams.get('ignoreTLS')==='true') throw new Error('SMTP certificate verification and TLS cannot be disabled.');
 if(!/^[^\r\n]+@[^\r\n]+$/.test(env.MAIL_FROM)) throw new Error('Configure a valid MAIL_FROM.');
}
