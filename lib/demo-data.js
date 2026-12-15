const date = (days = 0) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toISOString(); };
export function seed() {
  return {
    companies: [
      { id:'northstar', name:'Northstar Studio', industry:'Creative agency', status:'Active customer', owner:'Alex Morgan', initials:'NS', color:'lavender', website:'northstar.studio', tags:'Brand, Retainer' },
      { id:'acme', name:'Acme Ventures', industry:'Venture capital', status:'Active customer', owner:'Alex Morgan', initials:'AV', color:'peach', website:'acmeventures.co', tags:'Strategy' },
      { id:'fieldwork', name:'Fieldwork Co.', industry:'Design studio', status:'Lead', owner:'Alex Morgan', initials:'FC', color:'mint', website:'fieldwork.co', tags:'Discovery' },
      { id:'orbit', name:'Orbit Analytics', industry:'Technology', status:'Active customer', owner:'Alex Morgan', initials:'OA', color:'blue', website:'orbitanalytics.io', tags:'Growth' },
    ],
    contacts: [
      { id:'c1', companyId:'northstar', name:'Sarah Chen', email:'sarah@northstar.studio', title:'Marketing Director' },
      { id:'c2', companyId:'acme', name:'James Wilson', email:'james@acmeventures.co', title:'Founder' },
      { id:'c3', companyId:'fieldwork', name:'Maya Patel', email:'maya@fieldwork.co', title:'Creative Director' },
      { id:'c4', companyId:'orbit', name:'Daniel Brooks', email:'daniel@orbitanalytics.io', title:'Head of Growth' },
    ],
    timeline: [
      { id:'t1', companyId:'northstar', type:'Meeting', author:'Alex Morgan', content:'Sarah shared that the team is preparing for a new brand launch. We will send the updated proposal and timeline for review.', date:date(-1), analyzed:true },
      { id:'t2', companyId:'acme', type:'Email', author:'James Wilson', content:'Thanks for the thoughtful conversation. We would love to explore a broader strategy engagement next quarter.', date:date(-3), analyzed:false },
      { id:'t3', companyId:'fieldwork', type:'Note', author:'Alex Morgan', content:'Maya is interested in a discovery workshop for the upcoming website redesign.', date:date(-6), analyzed:false },
      { id:'t4', companyId:'orbit', type:'Meeting', author:'Alex Morgan', content:'Discussed the Q2 campaign results and the opportunity to improve lead quality.', date:date(-12), analyzed:false },
    ],
    commitments: [
      { id:'k1', companyId:'northstar', description:'Send updated proposal and timeline', owner:'Alex Morgan', due:date(0).slice(0,10), status:'open', sourceId:'t1' },
      { id:'k2', companyId:'acme', description:'Follow up on strategy workshop', owner:'Alex Morgan', due:date(-2).slice(0,10), status:'open' },
      { id:'k3', companyId:'orbit', description:'Share campaign performance report', owner:'Alex Morgan', due:date(2).slice(0,10), status:'open' },
    ],
    deals: [ { id:'d1', companyId:'northstar', title:'Brand launch support', value:'12000', stage:'Proposal' }, { id:'d2', companyId:'acme', title:'Strategy engagement', value:'8500', stage:'Qualified' }, { id:'d3', companyId:'fieldwork', title:'Website discovery', value:'6000', stage:'Lead' } ],
    goals:[{id:'g1', companyId:'northstar', title:'Launch the new brand with confidence', status:'Active'}],
    suggestions:[{id:'s1', companyId:'acme', sourceId:'t2', description:'Follow up about a broader strategy engagement next quarter', confidence:0.74, status:'pending'}],
    settings:{ ai:true, inactivity:30, workspace:'Studio workspace' }
  };
}
