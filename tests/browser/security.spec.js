import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { register, createWorkspaceUI, cleanupUsers, password, resetAuthRateWindow } from './helpers.js';

const ids=[];
test.beforeEach(async()=>{await resetAuthRateWindow();});
test.afterAll(async()=>{await cleanupUsers(ids);});
test('authenticated sessions, invitations, server-enforced roles and tenant boundaries',async({page,browser})=>{
  test.setTimeout(90000);
  await page.goto('/customers');
  await expect(page).toHaveURL(/\/login$/);
  // Sign up through the actual browser UI.
  const adminEmail='browser-'+randomUUID()+'@example.test';
  await page.goto('/signup');
  await page.getByLabel('Your name').fill('Security Admin');
  await page.getByLabel('Email',{exact:true}).fill(adminEmail);
  await page.getByLabel('Password',{exact:true}).fill(password);
  await page.getByRole('button',{name:'Create account',exact:true}).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  const session=await (await page.request.get('/api/auth/get-session')).json();ids.push(session.user.id);
  const workspaceId=await createWorkspaceUI(page,'Private team');
  const secret='Confidential customer '+randomUUID().slice(0,8);
  await page.goto('/customers');
  await page.getByLabel('Company name').fill(secret);
  const mutation=page.waitForRequest(r=>r.method()==='POST'&&new URL(r.url()).pathname==='/customers');
  await page.locator('#new').getByRole('button',{name:'Add customer'}).click();
  const request=await mutation;
  const payload=request.postDataBuffer();
  const requestHeaders=request.headers();
  const replayHeaders={Origin:'http://127.0.0.1:3100','content-type':requestHeaders['content-type'],...(requestHeaders['next-action']?{'next-action':requestHeaders['next-action']}:{})};
  await expect(page).toHaveURL(/\/customers\/.+/);
  const companyId=page.url().split('/').pop();
  const viewerContext=await browser.newContext(),otherContext=await browser.newContext();
  try {
    const viewerPage=await viewerContext.newPage(),otherPage=await otherContext.newPage();
    const viewer=await register(viewerPage,'Read Only Teammate');ids.push(viewer.id);
    const other=await register(otherPage,'Other Workspace Owner');ids.push(other.id);
    await createWorkspaceUI(otherPage,'Other team');
    await page.goto('/settings');
    await page.getByLabel('Invite by email').fill(viewer.email);
    await page.getByLabel('Invitation role',{exact:true}).selectOption('viewer');
    await page.getByRole('button',{name:'Invite member',exact:true}).click();
    const link=page.getByLabel('Private development invitation link');
    await expect(link).toBeVisible();
    const inviteURL=await link.inputValue();
    // The named recipient joins; an unrelated authenticated account cannot use it.
    await otherPage.goto(inviteURL);
    await otherPage.getByRole('button',{name:'Accept invitation'}).click();
    await expect(otherPage.locator('.form-error')).toContainText('different email');
    await viewerPage.goto(inviteURL);
    await viewerPage.getByRole('button',{name:'Accept invitation'}).click();
    await expect(viewerPage).toHaveURL('http://127.0.0.1:3100/');
    await viewerPage.goto('/customers');
    await expect(viewerPage.getByText(secret,{exact:true})).toBeVisible();
    await expect(viewerPage.locator('#new').getByRole('button',{name:'Add customer'})).toBeDisabled();
    expect((await viewerPage.request.get('/api/workspace/export')).status()).toBe(403);
    expect((await viewerPage.request.get('/api/desktop',{params:{workspace:workspaceId}})).status()).toBe(200);
    expect((await viewerPage.request.post('/api/desktop',{headers:{Origin:replayHeaders.Origin},data:{action:'create',workspaceId,kind:'companies',input:{name:'Viewer must not write'}}})).status()).toBe(403);
    // Replay the ADMIN'S actual server-action POST with a VIEWER'S session.
    const denied=await viewerPage.request.post('/customers',{headers:replayHeaders,data:payload});
    expect(denied.status()).toBeGreaterThanOrEqual(400);
    await page.goto('/customers');
    await expect(page.getByText(secret,{exact:true})).toHaveCount(1);
    // Guessing a record URL or searching from a different tenant reveals no record.
    await otherPage.goto('/customers/'+companyId);
    await expect(otherPage.getByText('Customer not found.')).toBeVisible();
    await otherPage.goto('/search?q='+encodeURIComponent(secret));
    await expect(otherPage.getByText('No matches found.')).toBeVisible();
    // Even a forged active-workspace cookie cannot grant membership.
    await otherContext.addCookies([{name:'relay-workspace',value:workspaceId,url:'http://127.0.0.1:3100',httpOnly:true,sameSite:'Lax'}]);
    const forged=await otherPage.request.post('/customers',{headers:replayHeaders,data:payload});
    expect(forged.status()).toBeGreaterThanOrEqual(400);
    await page.goto('/customers');
    await expect(page.getByText(secret,{exact:true})).toHaveCount(1);
    // Removing membership takes effect on the next request without signing out.
    await page.goto('/settings');
    const memberForm=page.locator('.member-row').filter({hasText:viewer.email}).filter({has:page.getByRole('combobox')});
    await memberForm.getByRole('combobox').selectOption('remove');
    await memberForm.getByRole('button',{name:'Update membership'}).click();
    await expect(memberForm).toHaveCount(0);
    await viewerPage.goto('/customers');
    await expect(viewerPage).toHaveURL(/\/onboarding$/);
    await expect(viewerPage.getByText(secret,{exact:true})).toHaveCount(0);
    // The auth library rejects cross-origin sign-out without killing the session.
    const csrf=await page.request.post('/api/auth/sign-out',{headers:{Origin:'https://evil.example'},data:{}});
    expect(csrf.status()).toBe(403);
    expect((await (await page.request.get('/api/auth/get-session')).json()).user.id).toBe(session.user.id);
    const oldCookies=(await page.context().cookies()).filter(c=>c.name.includes('session_token'));
    expect(oldCookies.length).toBeGreaterThan(0);
    expect(oldCookies[0].httpOnly).toBe(true);
    expect(oldCookies[0].sameSite).toBe('Lax');
    await page.goto('/');
    await page.getByRole('button',{name:'Sign out',exact:true}).first().click();
    await expect(page).toHaveURL(/\/login$/);
    const oldCookieHeader=oldCookies.map(c=>c.name+'='+c.value).join('; ');
    const revoked=await page.request.get('/api/auth/get-session',{headers:{cookie:oldCookieHeader}});
    expect(await revoked.json()).toBeNull();
    await page.goto('/customers');
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel('Email',{exact:true}).fill(adminEmail);
    await page.getByLabel('Password',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await expect(page).toHaveURL(/\/onboarding$/);
    // Rate limiting stays enabled in the test server, backed by PostgreSQL.
    const statuses=[];
    for(let i=0;i<11;i++) {
      const response=await page.request.post('/api/auth/sign-in/email',{headers:{Origin:'http://127.0.0.1:3100'},data:{email:adminEmail,password:'Incorrect-test-password'}});
      statuses.push(response.status());
    }
    expect(statuses).toContain(429);
    // Export and irreversible deletion require admin access and a fresh password check.
    await page.goto('/settings');
    const exported=await page.request.get('/api/workspace/export');
    expect(exported.status()).toBe(200);
    const archive=await exported.json();
    expect(archive.companies.some(c=>c.id===companyId)).toBe(true);
    expect(archive.auth_sessions).toBeUndefined();
    await page.getByText('Permanently delete this workspace',{exact:true}).click();
    await page.getByLabel('Type the exact workspace name: Private team').fill('Private team');
    await page.getByLabel('Confirm your current password').fill('Wrong-password-123!');
    await page.getByRole('button',{name:'Permanently delete workspace',exact:true}).click();
    await expect(page.locator('.form-error')).toContainText('Deletion refused');
    await page.getByLabel('Type the exact workspace name: Private team').fill('Private team');
    await page.getByLabel('Confirm your current password').fill(password);
    await page.getByRole('button',{name:'Permanently delete workspace',exact:true}).click();
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByText('Private team',{exact:true})).toHaveCount(0);
  } finally {await viewerContext.close();await otherContext.close();}
});
