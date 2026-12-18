import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { register, createWorkspaceUI, cleanupUsers } from './helpers.js';

const name='Browser customer '+randomUUID().slice(0,8);
let companyId;
const userIds=[];
test.beforeEach(async({page})=>{
  const user=await register(page,'Browser account manager');userIds.push(user.id);
  await createWorkspaceUI(page,'Browser CRM workspace',true);
  await expect(page).toHaveTitle('Kinlo — Relationships, remembered.');
  const logo=page.getByRole('img',{name:'Kinlo',exact:true});
  await expect(logo).toBeVisible();
  expect(await logo.evaluate(img=>img.complete&&img.naturalWidth>0)).toBeTruthy();
  expect(await page.locator('.primary').first().evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgb(72, 67, 168)');
});
test.afterAll(async()=>{await cleanupUsers(userIds);});
test('customer → conversation → analyze → review → approve → Today',async({page})=>{
  await page.goto('/customers');
  await page.getByLabel('Company name').fill(name);
  await page.locator('#new').getByRole('button',{name:'Add customer'}).click();
  await expect(page).toHaveURL(/\/customers\/.+/);
  companyId=page.url().split('/').pop();
  await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
  const description='We will send the browser test proposal';
  await page.getByPlaceholder('Add a note or meeting summary...').fill(description+'.');
  await page.getByRole('button',{name:'Add to timeline'}).click();
  await page.getByRole('button',{name:'Analyze with mock AI'}).click();
  await expect(page.getByText('Mock analysis complete')).toBeVisible();
  await page.goto('/review');
  const card=page.locator('.review-card').filter({hasText:name});
  await expect(card.getByRole('link',{name:'View note on timeline'})).toHaveAttribute('href',new RegExp(companyId));
  await card.getByLabel('Proposed commitment').fill(description+' (reviewed)');
  await card.locator('input[type=date]').fill(new Date().toISOString().slice(0,10));
  await card.getByRole('button',{name:'Approve commitment'}).click();
  await expect(card).toHaveCount(0);
  await page.goto('/customers/'+companyId);
  await expect(page.getByText(description+' (reviewed)',{exact:true})).toHaveCount(1);
  await page.goto('/');
  await expect(page.getByText(description+' (reviewed)',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Complete '+description+' (reviewed)',exact:true}).click();
  await expect(page.getByText(description+' (reviewed)',{exact:true})).toHaveCount(0);
});
test('main screens render without horizontal overflow at mobile and desktop widths',async({page})=>{
  for(const width of [390,1440]) {
    await page.setViewportSize({width,height:900});
    for(const url of ['/','/customers','/contacts','/pipeline','/review','/search','/settings']) {
      await page.goto(url);
      await expect(page.locator('h1')).toBeVisible();
      const overflow=await page.evaluate(()=>Array.from(document.querySelectorAll('body *')).filter(e=>e.getBoundingClientRect().right>innerWidth+1 && getComputedStyle(e).position!=='fixed').slice(0,12).map(e=>e.tagName+'.'+e.className));
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),`${url} at ${width}px: ${overflow.join(', ')}`).toBeTruthy();
    }
    await page.goto('/');
    await page.screenshot({path:`test-results/today-${width}.png`,fullPage:true,caret:'initial'});
  }
});
