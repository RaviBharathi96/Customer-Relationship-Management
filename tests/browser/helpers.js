import { expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { pool, closeDatabase } from '../../lib/db.js';
export const password='Fictional-test-only-Password-917!';
export async function register(page,who='Browser user') {
  const email='browser-'+randomUUID()+'@example.test';
  const response=await page.request.post('/api/auth/sign-up/email',{headers:{Origin:'http://127.0.0.1:3100'},data:{email,password,name:who}});
  expect(response.status()).toBe(200);
  const data=await response.json();
  return {id:data.user.id,email};
}
export async function createWorkspaceUI(page,name,loadDemo=false) {
  await page.goto('/onboarding');
  await page.getByLabel('Workspace name',{exact:true}).fill(name);
  if(loadDemo) await page.getByLabel('Include fictional sample data').check();
  await page.getByRole('button',{name:'Create workspace',exact:true}).click();
  await expect(page).toHaveURL('http://127.0.0.1:3100/');
  return (await page.context().cookies()).find(c=>c.name==='relay-workspace').value;
}
// Isolate security-test counters from other specs while leaving actual rate
// limiting enabled during the test itself. Never point this helper at app data.
export async function resetAuthRateWindow() {
  const url=process.env.TEST_DATABASE_URL;
  if(!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Unsafe test database');
  const original=process.env.DATABASE_URL;
  process.env.DATABASE_URL=url;
  try {await pool().query('TRUNCATE auth_rate_limits');}
  finally {await closeDatabase();process.env.DATABASE_URL=original;}
}
export async function cleanupUsers(ids) {
  const original=process.env.DATABASE_URL;
  process.env.DATABASE_URL=process.env.TEST_DATABASE_URL;
  try {
    await pool().query('DELETE FROM workspaces WHERE id IN (SELECT workspace_id FROM memberships WHERE user_id=ANY($1::text[]) AND role=\'admin\')',[ids]);
    await pool().query('DELETE FROM auth_users WHERE id=ANY($1::text[])',[ids]);
    await pool().query('DELETE FROM security_events WHERE actor=ANY($1::text[])',[ids]);
    await pool().query('DELETE FROM app_rate_limits WHERE split_part(key,\':\',1)=ANY($1::text[])',[ids]);
  } finally {await closeDatabase();process.env.DATABASE_URL=original;}
}
