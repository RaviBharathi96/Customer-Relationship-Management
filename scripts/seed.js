import { seed } from '../lib/demo-data.js';
import { localWorkspace, closeDatabase, useOperatorDatabase } from '../lib/db.js';
import { importWorkspace } from '../lib/repository.js';

try {
  useOperatorDatabase();
  await importWorkspace(localWorkspace(),seed());
  console.log('Created fictional local-demo workspace. Existing workspaces are never overwritten by this command.');
} catch {
  console.error('Seed failed. Ensure migrations ran, RELAY_LOCAL_DEMO=true, and the local-demo workspace does not already exist.');
  process.exitCode=1;
} finally { await closeDatabase(); }
