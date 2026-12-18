import { config } from 'dotenv';
import { spawn } from 'node:child_process';
config({path:process.env.BACKUP_ENV_FILE||'.secrets/backup.env',quiet:true});
try {
 if(!process.env.BACKUP_DATABASE_URL) throw new Error('BACKUP_DATABASE_URL is required in the protected backup env file.');
 const url=new URL(process.env.BACKUP_DATABASE_URL);
 const env={...process.env,PGHOST:url.hostname,PGPORT:url.port||'5432',PGDATABASE:decodeURIComponent(url.pathname.slice(1)),PGUSER:decodeURIComponent(url.username),PGPASSWORD:decodeURIComponent(url.password)};
 for(const [key,value] of url.searchParams) {
  const mapping={sslmode:'PGSSLMODE',sslrootcert:'PGSSLROOTCERT',sslcert:'PGSSLCERT',sslkey:'PGSSLKEY'};
  if(mapping[key]) env[mapping[key]]=value;
 }
 env.PATH=[process.env.PG_BIN_DIR||(process.platform==='darwin'?'/opt/homebrew/opt/postgresql@17/bin':''),env.PATH].filter(Boolean).join(':');
 const child=spawn('bash',['ops/backup.sh'],{env,stdio:['ignore','inherit','ignore']});
 const timer=setTimeout(()=>{child.kill('SIGTERM');process.exitCode=1;},10*60*1000);timer.unref();
 child.on('exit',code=>{clearTimeout(timer);if(code!==0){console.error('Encrypted backup failed. Inspect database/key/storage availability; details redacted.');process.exitCode=1;}});
} catch(error) {console.error('Backup configuration is missing or invalid. No unencrypted backup was written.');process.exitCode=1;}
