import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { cleanupUsers, password } from './helpers.js';

const origin = 'http://127.0.0.1:3100';

test('desktop API uses the shared session and saves a CRM workflow', async ({ request }) => {
  const email = `desktop-${randomUUID()}@example.test`;
  const ids = [];
  const post = (path, data) => request.post(path, { headers: { Origin: origin }, data });
  const signOut = () => post('/api/auth/sign-out', {});
  try {
    expect((await request.get('/api/desktop')).status()).toBe(401);
    const signUp = await post('/api/auth/sign-up/email', { email, password, name: 'Desktop Tester' });
    expect(signUp.status()).toBe(200);
    ids.push((await signUp.json()).user.id);
    expect((await signOut()).ok()).toBe(true);
    const signedIn = await post('/api/auth/sign-in/email', { email, password, rememberMe: false });
    expect(signedIn.ok()).toBe(true);
    const profile = await request.get('/api/desktop');
    expect(profile.headers()['cache-control']).toBe('no-store');
    expect(await profile.json()).toEqual({ name: 'Desktop Tester', workspaces: [] });

    expect((await post('/api/desktop', { action: 'createWorkspace', name: 'x'.repeat(70000) })).status()).toBe(413);
    expect((await request.post('/api/desktop', { headers: { Origin: origin, 'Content-Type': 'application/json' }, data: '{' })).status()).toBe(400);
    expect((await request.post('/api/desktop', { headers: { Origin: origin, 'Content-Type': 'text/plain' }, data: '{}' })).status()).toBe(415);
    const created = await post('/api/desktop', { action: 'createWorkspace', name: 'Desktop Test' });
    expect(created.status()).toBe(201);
    const { id: workspaceId } = await created.json();
    const workspace = () => request.get('/api/desktop', { params: { workspace: workspaceId } });
    const mutate = (action, fields) => post('/api/desktop', { workspaceId, action, ...fields });
    expect((await request.get('/api/desktop', { params: { workspace: randomUUID() } })).status()).toBe(403);
    expect((await request.post('/api/desktop', { data: { action: 'createWorkspace', name: 'No origin' } })).status()).toBe(403);
    const create = async (kind, input) => {
      const result = await mutate('create', { kind, input });
      expect(result.status()).toBe(201);
      return (await result.json()).id;
    };

    const companyId = await create('companies', { name: 'Fictional Customer' });
    await create('contacts', { companyId, name: 'Test Contact', email: 'contact@example.test' });
    const activity = await create('timeline', { companyId, content: 'We will send the proposal.' });
    const deal = await create('deals', { companyId, title: 'Proposal', value: '1250.00' });
    await create('goals', { companyId, title: 'Build the relationship' });
    expect((await mutate('move', { id: deal, stage: 'Proposal' })).ok()).toBe(true);
    expect((await mutate('analyze', { id: activity })).ok()).toBe(true);
    const data = await (await workspace()).json();
    expect(data.role).toBe('admin');
    expect(data.companies[0]).toMatchObject({ id: companyId, name: 'Fictional Customer', owner: 'Desktop Tester' });
    expect(data.deals[0]).toMatchObject({ id: deal, value: '1250.00', stage: 'Proposal' });
    expect(data.suggestions[0]).toMatchObject({ sourceId: activity, status: 'pending' });
    expect((await mutate('review', { id: data.suggestions[0].id, decision: 'approve', description: 'Send the proposal' })).ok()).toBe(true);
    const commitment = (await (await workspace()).json()).commitments[0];
    expect((await mutate('complete', { id: commitment.id })).ok()).toBe(true);
    expect((await (await workspace()).json()).commitments[0].status).toBe('completed');
    expect((await signOut()).ok()).toBe(true);
    expect((await workspace()).status()).toBe(401);
  } finally {
    if (ids.length) await cleanupUsers(ids);
  }
});
