const day = 24 * 60 * 60 * 1000;

export function customersNeedingFollowUp({companies,timeline,settings}, now = new Date()) {
  const cutoff = now.getTime() - settings.inactivity * day;
  const lastContact = new Map();
  for (const entry of timeline) {
    const previous = lastContact.get(entry.companyId);
    if (!previous || entry.date > previous) lastContact.set(entry.companyId,entry.date);
  }
  return companies
    .filter(c => !c.archivedAt && !['Inactive','Former customer'].includes(c.status))
    .map(customer => ({customer,lastContactAt:lastContact.get(customer.id) ?? null}))
    .filter(({customer,lastContactAt}) => Date.parse(lastContactAt ?? customer.createdAt) <= cutoff)
    .sort((a,b) => Date.parse(a.lastContactAt ?? a.customer.createdAt) - Date.parse(b.lastContactAt ?? b.customer.createdAt)
      || a.customer.name.localeCompare(b.customer.name));
}
