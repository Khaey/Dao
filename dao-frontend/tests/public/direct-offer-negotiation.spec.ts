import { expect, test, type Page } from '@playwright/test';
import { signIn, noSideScroll } from './support/signed-in';

// Les captures de visa sont produites localement sur demande, jamais dans les
// artefacts de ce dépôt public, y compris en cas d'échec du test.
test.use({screenshot:'off',trace:'off',video:'off'});

const project='20000000-0000-4000-8000-000000000001';
const user='10000000-0000-4000-8000-000000000001';
const version={bid_item_id:'i1',bid_version_id:'v1',request_id:'r1',version_no:1,status:'submitted',
  lot_title:'Maçonnerie',contractor_name:'Atelier Sami',price_millimes:10000000,duration_days:30,
  inclusions:'Murs et enduits',exclusions:'Peinture',can_respond:true,counters:[],feedback:[]};

async function open(page: Page, role:'client'|'contractor', initialPending=false) {
  const calls:{name:string;body:any}[]=[];
  let pending=initialPending, withdrawn=false, resubmitted=false, answered=false;
  await page.route('**/rest/v1/**', route => {
    const name=new URL(route.request().url()).pathname.split('/').pop()!;
    const body=route.request().method()==='POST'?route.request().postDataJSON():null;
    if(name==='direct_offer_negotiation_v1') {
      const current=resubmitted?{...version,bid_item_id:'i2',bid_version_id:'v2',version_no:2}:version;
      const offer={...current,awarded:false,can_accept:role==='client'&&!pending&&!withdrawn,
        can_counter:role==='client'&&!pending&&!withdrawn,can_withdraw:role==='contractor'&&!withdrawn,
        blocked:pending?'pending':null};
      const previous={...version,status:resubmitted?(answered?'superseded':'withdrawn'):'submitted',can_respond:role==='contractor'&&pending,
        counters:pending||answered?[{id:'c1',status:answered?'accepted':'pending',amount_millimes:9000000,terms:{duration_days:25,inclusions:'Murs et enduits',exclusions:'Peinture'},note:'Délai proposé',author_id:'client',respondent_id:'artisan'}]:[],feedback:[]};
      return route.fulfill({json:{viewer_role:role,eligible_lots:role==='contractor'?[{request_id:'r1',title:'Maçonnerie'}]:[],
        offers:withdrawn&&role==='client'?[]:[offer],
        history:resubmitted?[{...current,status:'submitted',can_respond:false,counters:[],feedback:[]},previous]:
          [{...previous,status:withdrawn?'withdrawn':previous.status}]
      }});
    }
    if(['propose_direct_offer_counter_v1','record_direct_offer_feedback_v1','withdraw_bid_version','submit_direct_offer_v1','respond_bid_counter'].includes(name)) {
      calls.push({name,body});
      if(name==='propose_direct_offer_counter_v1')pending=true;
      if(name==='withdraw_bid_version')withdrawn=true;
      if(name==='submit_direct_offer_v1'){withdrawn=false;resubmitted=true;}
      if(name==='respond_bid_counter'){pending=false;answered=true;resubmitted=body.p_accept;}
      return route.fulfill({json:{id:'c1'}});
    }
    if(name==='projects')return route.fulfill({json:{id:project,status:'draft',project_type:'renovation',project_stage:'not_started',client_id:user,confirmed_at:'2026-01-01T00:00:00Z'}});
    if(name==='project_versions')return route.fulfill({json:[{id:'pv1',project_id:project,version_no:1,status:'draft',title:'Rénovation appartement',description:'Maçonnerie',project_type:'renovation'}]});
    if(name==='project_decisions_v1')return route.fulfill({json:{items:[],total:0,mineCount:0,byKind:{}}});
    return route.fulfill({json:body?null:[]});
  });
  await page.route('**/api/**', route => {
    if(route.request().url().includes('/api/projects/team'))return route.fulfill({json:{data:{
      members:[{id:'m1',user_id:user,name:'Compte essai',participation_role:role,status:'accepted',created_at:'2026-01-01T00:00:00Z'}],
      invitations:[],events:[],is_client:role==='client',can_prepare:role==='client',can_view_private_details:role==='client'
    }}});
    if(route.request().url().includes('/api/support/summary'))return route.fulfill({json:{data:{unread:0,open:0}}});
    return route.fulfill({status:503,json:{error:'indisponible'}});
  });
  await signIn(page,role,role==='client'?'Client Essai':'Artisan Essai');
  return {calls, goto:()=>page.goto(`/app/projects/${project}?tab=decisions#direct-offers`)};
}

test('Client : négocier les conditions et conserver le rattachement après refus',async({page})=>{
  const {calls,goto}=await open(page,'client'); await goto();
  const panel=page.locator('#direct-offers');
  await expect(panel.getByRole('heading',{name:'Offres directes (professionnels connus)'})).toBeVisible();
  await panel.getByRole('button',{name:'Contre-proposer'}).click();
  await expect(panel.getByRole('button',{name:'Accepter et attribuer'})).toHaveCount(0);
  await expect(panel.getByRole('button',{name:'Envoyer la réponse'})).toHaveCount(1);
  await panel.getByRole('button',{name:'Annuler'}).click();
  await expect(panel.getByRole('button',{name:'Accepter et attribuer'})).toBeVisible();
  expect(calls).toHaveLength(0);
  await panel.getByRole('button',{name:'Contre-proposer'}).click();
  await panel.getByLabel('Prix en TND').fill('9000');
  await panel.getByLabel('Délai (jours)').fill('25');
  await panel.getByLabel('Commentaire').fill('Délai proposé');
  const contrast=await panel.getByRole('button',{name:'Envoyer la réponse'}).evaluate(el=>{
    const style=getComputedStyle(el);
    const luminance=(color:string)=>{
      const rgb=(color.match(/[\d.]+/g)??[]).slice(0,3).map(Number).map(v=>{
        const c=v/255; return c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4;
      });
      return rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722;
    };
    const a=luminance(style.color), b=luminance(style.backgroundColor);
    return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
  await panel.getByRole('button',{name:'Envoyer la réponse'}).click();
  await expect(panel.getByText('Contre-proposition en attente.')).toBeVisible();
  expect(calls[0]).toMatchObject({name:'propose_direct_offer_counter_v1',body:{p_item:'i1',p_price:9000000,p_days:25,p_inclusions:'Murs et enduits',p_exclusions:'Peinture'}});
  await expect(panel.getByRole('button',{name:'Accepter et attribuer'})).toHaveCount(0);
});

test('Artisan : retrait, nouvelle offre et relecture',async({page})=>{
  const {calls,goto}=await open(page,'contractor'); await goto();
  const panel=page.locator('#direct-offers');
  await expect(panel.getByRole('button',{name:"Envoyer l'offre au Client"})).toBeVisible();
  await expect(panel.getByRole('button',{name:'Retirer l’offre'})).toBeVisible();
  await panel.getByRole('button',{name:'Retirer l’offre'}).click();
  await panel.getByLabel('Lot',{exact:true}).selectOption('r1');
  await expect(panel.getByRole('button',{name:'Nouvelle offre'})).toBeVisible();
  await panel.getByLabel('Prix en TND').fill('9500');
  await panel.getByLabel('Prestations incluses').fill('Murs et enduits');
  await panel.getByRole('button',{name:'Nouvelle offre'}).click();
  await expect.poll(()=>calls.map(c=>c.name)).toEqual(['withdraw_bid_version','submit_direct_offer_v1']);
  await panel.getByText('Historique des offres').click();
  await expect(panel.getByText(/Maçonnerie · Atelier Sami · Version 2/)).toBeVisible();
});

test('Artisan : réponse aux conditions proposées',async({page})=>{
  const {calls,goto}=await open(page,'contractor',true); await goto();
  const panel=page.locator('#direct-offers');
  await panel.getByText('Historique des offres').click();
  await expect(panel.getByText('Délai proposé')).toBeVisible();
  await panel.getByRole('button',{name:'Accepter les conditions'}).click();
  await expect.poll(()=>calls.map(c=>c.name)).toEqual(['respond_bid_counter']);
  expect(calls[0].body).toMatchObject({p_id:'c1',p_accept:true});
  await expect(panel.getByRole('status')).toContainText('Conditions acceptées');
  await expect(panel.getByText(/Maçonnerie · Atelier Sami · Version 2/)).toBeVisible();
});

for(const role of ['client','contractor'] as const)for(const lang of ['fr','ar'] as const) {
  test(`captures offres directes ${role} ${lang}`,async({page,isMobile})=>{
    const {goto}=await open(page,role);
    if(lang==='ar')await page.evaluate(()=>localStorage.setItem('dao:langue','ar'));
    await goto();
    const panel=page.locator('#direct-offers');
    await expect(panel).toBeVisible();
    if(lang==='ar')await expect(page.locator('html')).toHaveAttribute('dir','rtl');
    if(role==='client') {
      await panel.getByRole('button',{name:lang==='fr'?'Contre-proposer':'اقترح سوم آخر'}).click();
      await expect(panel.locator('form')).toBeVisible();
    } else {
      await panel.getByRole('combobox',{name:lang==='fr'?'Lot':'القسم'}).selectOption('r1');
      await expect(panel.locator('form')).toBeVisible();
    }
    await noSideScroll(page);
    const form=panel.locator('form');
    await form.evaluate(el=>el.scrollIntoView({block:'start'}));
    await page.evaluate(()=>window.scrollBy(0,-75));
    await page.addStyleTag({content:'nextjs-portal { display: none !important; }'});
    if(process.env.SHOTS)await page.screenshot({path:`${process.env.SHOTS}/1124-${role}-${lang}-${isMobile?'390':'1440'}.png`,animations:'disabled',scale:'css'});
  });
}
