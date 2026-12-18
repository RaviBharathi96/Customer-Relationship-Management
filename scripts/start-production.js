import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { validateProductionConfig } from '../lib/production-config.js';
import { assertRestrictedDatabases } from '../lib/database-check.js';
import { closeDatabase } from '../lib/db.js';
import { verifyMailTransport } from '../lib/mail.js';
const require=createRequire(import.meta.url);
process.env.NODE_ENV='production';
try {
 validateProductionConfig();
 await assertRestrictedDatabases();await verifyMailTransport();await closeDatabase();
 const child=spawn(process.execPath,[require.resolve('next/dist/bin/next'),'start','--hostname',process.env.KINLO_BIND_HOST||'127.0.0.1'],{stdio:'inherit',env:process.env});
 for(const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>child.kill(signal));
 child.on('exit',code=>{process.exitCode=code??1;});
} catch(error) {
 console.error('Production startup refused:',error.message);
 await closeDatabase();process.exitCode=1;
}
