import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { closeDatabase, localWorkspace, useOperatorDatabase } from '../lib/db.js';
import { importWorkspace } from '../lib/repository.js';

// One-time, explicit import only. The running app never reads this file.
try {
  useOperatorDatabase();
  const file=process.argv[2];
  if(!file) throw new Error('A file argument is required');
  const data=JSON.parse(await readFile(resolve(file),'utf8'));
  await importWorkspace(localWorkspace(),data);
  console.log('Imported legacy JSON into an empty local-demo workspace. The original file is unchanged.');
} catch {
  console.error('Import failed. Provide a valid legacy JSON file and an empty, migrated database. Existing workspaces are never overwritten. No records from a failed import are saved.');
  process.exitCode=1;
} finally { await closeDatabase(); }
