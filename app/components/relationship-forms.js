import { archiveRelationship, editContact, editCustomer } from '../actions.js';

function ArchiveForm({kind,record,label}) {
  const decision=record.archivedAt?'restore':'archive';
  return <form action={archiveRelationship} className="mini-form">
    <input type="hidden" name="kind" value={kind}/>
    <input type="hidden" name="id" value={record.id}/>
    <button className="button secondary" name="decision" value={decision}>{record.archivedAt?'Restore':'Archive'} {label}</button>
  </form>;
}

export function CustomerEditor({record,role}) {
  if (role==='viewer' && !record.archivedAt) return null;
  return <section className="card form-card">
    {record.archivedAt ? <><h2>Archived customer</h2><p>Timeline, contacts and commitments are kept. Restore to return this customer to the active list.</p></> :
      <details><summary>Edit customer</summary>
        <form action={editCustomer} className="form-grid mini-form">
          <input type="hidden" name="id" value={record.id}/>
          <label>Company name<input name="name" defaultValue={record.name} required maxLength={200}/></label>
          <label>Industry<input name="industry" defaultValue={record.industry} maxLength={200}/></label>
          <label>Website<input name="website" defaultValue={record.website} maxLength={500}/></label>
          <label>Status<select name="status" defaultValue={record.status}>{['Lead','Active customer','Inactive','Former customer'].map(s=><option key={s}>{s}</option>)}</select></label>
          <label>Tags<input name="tags" defaultValue={record.tags} maxLength={1000}/></label>
          <button className="button primary">Save customer</button>
        </form>
      </details>}
    {role!=='viewer' && <ArchiveForm kind="companies" record={record} label="customer"/>}
  </section>;
}

export function ContactEditor({record,companies}) {
  return <div>
    {!record.archivedAt && <details><summary>Edit contact</summary>
      <form action={editContact} className="stack mini-form">
        <input type="hidden" name="id" value={record.id}/>
        <label>Full name<input name="name" defaultValue={record.name} required maxLength={200}/></label>
        <label>Email<input name="email" type="email" defaultValue={record.email} required maxLength={320}/></label>
        <label>Job title<input name="title" defaultValue={record.title} maxLength={200}/></label>
        <label>Company<select name="companyId" defaultValue={record.companyId??''}><option value="">No company</option>
          {companies.filter(c=>!c.archivedAt || c.id===record.companyId).map(c=><option value={c.id} key={c.id}>{c.name}</option>)}
        </select></label>
        <button className="button primary">Save contact</button>
      </form>
    </details>}
    <ArchiveForm kind="contacts" record={record} label="contact"/>
  </div>;
}
