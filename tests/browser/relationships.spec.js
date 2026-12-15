import { test, expect } from '@playwright/test';
import { register, createWorkspaceUI, cleanupUsers } from './helpers.js';

test('edit, archive, and restore customers and contacts',async({page})=>{
  const user=await register(page,'Fictional record keeper');
  try {
    await createWorkspaceUI(page,'Fictional records');
    await page.goto('/customers');
    await page.getByLabel('Company name').fill('Fictional Studio');
    await page.getByRole('button',{name:'Add customer'}).click();
    await expect(page.getByRole('heading',{name:'Fictional Studio',exact:true})).toBeVisible();
    await page.getByText('Edit customer',{exact:true}).click();
    await page.getByLabel('Company name').fill('Fictional Studio North');
    await page.getByRole('button',{name:'Save customer'}).click();
    await expect(page.getByRole('heading',{name:'Fictional Studio North',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Archive customer'}).click();
    await expect(page.getByRole('heading',{name:'Archived customer',exact:true})).toBeVisible();
    await page.getByRole('link',{name:'All customers'}).click();
    await expect(page.getByRole('link',{name:/Fictional Studio North/})).toHaveCount(0);
    await page.getByRole('link',{name:'Archived customers'}).click();
    await page.getByRole('link',{name:/Fictional Studio North/}).click();
    await page.getByRole('button',{name:'Restore customer'}).click();
    await expect(page.getByRole('button',{name:'Archive customer'})).toBeVisible();

    await page.goto('/contacts');
    const add=page.locator('form').filter({has:page.getByRole('button',{name:'Add contact',exact:true})});
    await add.getByLabel('Full name').fill('Fictional Contact');
    await add.getByLabel('Email').fill('fictional@example.test');
    await add.getByLabel('Company').selectOption({label:'Fictional Studio North'});
    await add.getByRole('button',{name:'Add contact',exact:true}).click();
    const original=page.getByRole('row',{name:/Fictional Contact/});
    await original.getByText('Edit contact',{exact:true}).click();
    await original.getByLabel('Full name').fill('Corrected Contact');
    await original.getByRole('button',{name:'Save contact'}).click();
    const corrected=page.getByRole('row',{name:/Corrected Contact/});
    await corrected.getByRole('button',{name:'Archive contact'}).click();
    await expect(corrected).toHaveCount(0);
    await page.getByRole('link',{name:'Archived contacts'}).click();
    await corrected.getByRole('button',{name:'Restore contact'}).click();
    await expect(corrected).toHaveCount(0);
    await page.getByRole('link',{name:'Active contacts'}).click();
    await expect(corrected).toBeVisible();
  } finally { await cleanupUsers([user.id]); }
});
