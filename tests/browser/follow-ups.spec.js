import { test, expect } from '@playwright/test';
import { Client } from 'pg';
import { register, createWorkspaceUI, cleanupUsers } from './helpers.js';

// Use a fictional week's worth of conversations without changing the app clock.
test('Today uses the workspace threshold and logging a conversation clears the reminder',async({page})=>{
  const user = await register(page,'Fictional account manager');
  try {
    const workspace = await createWorkspaceUI(page,'Fictional follow-up week');
    const db = new Client({connectionString:process.env.TEST_DATABASE_URL});
    await db.connect();
    try {
      for (let day=0;day<7;day++) {
        const id = `week-${day}`;
        await db.query("INSERT INTO companies (workspace_id,id,name,status) VALUES ($1,$2,$3,'Active customer')",[workspace,id,`Fictional customer ${day}`]);
        await db.query("INSERT INTO timeline_items (workspace_id,id,company_id,type,author,content,occurred_at) VALUES ($1,$2,$2,'Meeting','Fictional account manager','Sample check-in',now()-make_interval(days => $3))",[workspace,id,day]);
      }
    } finally { await db.end(); }

    const followUps = page.getByRole('region',{name:'Who needs a follow-up?'});
    await page.reload();
    await expect(followUps.getByText('No customers need a follow-up right now.')).toBeVisible();
    await page.goto('/settings');
    await page.getByLabel('Inactivity threshold (days)').fill('3');
    await page.getByRole('button',{name:'Save settings'}).click();
    await expect(page.getByLabel('Inactivity threshold (days)')).toHaveValue('3');
    await page.getByRole('link',{name:'Today',exact:true}).click();

    const links = followUps.getByRole('link',{name:/^Log conversation for/});
    await expect(links).toHaveCount(4);
    await expect(links.first()).toHaveAccessibleName('Log conversation for Fictional customer 6');
    await expect(followUps.locator('time').first()).toHaveAttribute('datetime',/^\d{4}-\d{2}-\d{2}T/);
    const reminder = followUps.getByRole('link',{name:'Log conversation for Fictional customer 6'});
    await reminder.click();
    await expect(page).toHaveURL(/\/customers\/week-6#log-conversation$/);
    await page.getByRole('textbox',{name:'Conversation notes'}).fill('Fictional customer checked in today.');
    await page.getByRole('button',{name:'Add to timeline'}).click();
    await expect(page.getByText('Fictional customer checked in today.',{exact:true})).toBeVisible();
    await page.getByRole('link',{name:'Today',exact:true}).click();
    await expect(reminder).toHaveCount(0);
    await expect(links).toHaveCount(3);
  } finally { await cleanupUsers([user.id]); }
});
