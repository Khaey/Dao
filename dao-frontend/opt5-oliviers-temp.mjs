import { chromium } from 'playwright';
import { createServerClient } from '@supabase/ssr';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const projectId = 'e22e3f86-3c75-4f90-8391-56325b7e318e';
const origin = 'https://dao-dev.logiclab.fr';
const api = 'https://nmbpjdltirotoifwuzat.supabase.co';
const day = new Intl.DateTimeFormat('sv-SE',{timeZone:'Africa/Tunis'}).format(new Date());
assert(process.env.CLIENT_ID && process.env.PUBLIC_KEY && !process.env.DEV_ADMIN);
const browser = await chromium.launch({env:{HOME:process.env.HOME,PATH:process.env.PATH}});
mkdirSync('oliviers-captures',{recursive:true});
let stage = 'connexion';
async function login(role) {
  stage = 'connexion '+role;
  const page = await browser.newPage({baseURL:origin,locale:'fr-FR',timezoneId:'Africa/Tunis'});
  await page.goto('/auth/login');
  assert(new URL(page.url()).origin === origin);
  await page.getByPlaceholder('Votre email').fill(process.env[role+'_EMAIL']);
  const field = page.getByPlaceholder('Mot de passe');
  await field.fill(process.env[role+'_PASSWORD']);
  await field.press('Enter');
  await page.waitForURL(url=>url.origin===origin && url.pathname.startsWith('/app'));
  const db = createServerClient(api,process.env.PUBLIC_KEY,{cookies:{
    getAll:()=>page.context().cookies(origin),setAll:()=>{throw Error('session');}
  }});
  const {data:{user}}=await db.auth.getUser();
  assert(user && (role!=='CLIENT'||user.id===process.env.CLIENT_ID));
  console.log(stage+' OK');
  return {page,db};
}
async function rpc(actor,name,args) {
  const {data,error}=await actor.db.rpc(name,args);
  if(error){
    console.log(stage,name,String(error.code).match(/^[A-Z0-9]{5,12}$/)?.[0]??'RPC');
    throw Error('RPC');
  }
  assert(data && !data.moneyMoved);
  return data;
}
const command=(actor,kind,action,input,id)=>rpc(actor,'lot_'+kind+'_command_v1',{
  p_action:action,p_input:input,p_idempotency_key:'opt5.villa.'+kind+'.'+action+'.'+id
});
const receipts=actor=>rpc(actor,'lot_receptions_v1',{p_project_id:projectId});
const payments=actor=>rpc(actor,'lot_payments_snapshot_v1',{p_project_id:projectId});
const summary='/app/projects/'+projectId;
const section=name=>'/app/native-execution/'+projectId+'?section='+name;
async function photos({page},path,label) {
  stage='capture '+label;
  for(const [device,width,height] of [['desktop',1440,900],['mobile',390,844]]){
    await page.setViewportSize({width,height});
    await page.goto(path);
    await page.locator('main').getByText(/Villa Oliviers/i).first().waitFor({timeout:25000});
    assert(page.url().startsWith(origin+path.split('?')[0]));
    await page.evaluate(async()=>{await document.fonts.ready;window.scrollTo(0,0)});
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
    console.log(label,device,'débordement',overflow);
    await page.screenshot({path:'oliviers-captures/'+device+'-'+label+'.png',fullPage:true,
      animations:'disabled',mask:[page.getByText(/@|(?:\d[ .-]?){8,}/),page.locator('input,textarea,[data-testid="user-menu"]')]});
  }
}
try {
  const client=await login('CLIENT'), a=await login('A'), b=await login('B');
  stage='contrôle du périmètre';
  const base=await payments(client);
  assert(base.declarativeOnly && base.moneyMoved===false && base.lots.length===9);
  const owners=new Map();
  for(const [actor,count,total] of [[a,5,81480000],[b,4,190120000]]) {
    const {lots}=await payments(actor);
    assert(lots.length===count && lots.reduce((v,l)=>v+Number(l.summary.revisedMillimes),0)===total);
    for(const l of lots){
      assert(l.active && l.viewerRole==='contractor' && !owners.has(l.awardItemId));
      owners.set(l.awardItemId,actor);
    }
  }
  for(const lot of base.lots) assert(lot.active && lot.viewerRole==='client' && owners.has(lot.awardItemId));
  const initial=await receipts(client);
  assert(['none','agreement'].includes(initial.rule));
  if(!initial.closure.closed){
    await photos(client,summary,'01-client');
    for(const percent of [20,100]){
      stage='interventions '+percent;
      for(const {awardItemId:id} of base.lots) {
        await rpc(owners.get(id),'record_site_intervention_v2',{
          p_award_item_id:id,p_bid_sub_lot_id:null,p_work_date:day,
          p_note:'TEST OPT 5 — simulation '+percent+' %',p_percent:percent,
          p_quote_line_id:null,p_executed_quantity_milli:null,p_quantity_unit:null,p_document_ids:[],
          p_idempotency_key:'opt5.villa.avancement.'+percent+'.'+id
        });
      }
      await photos(client,summary,percent===20?'02-avancement-20':'03-avancement-100');
    }
    stage='soldes déclaratifs';
    for(const {awardItemId:id,summary:money} of base.lots){
      const amountMillimes=Number(money.revisedMillimes);
      const entry=await command(client,'payment','declare',{awardItemId:id,amountMillimes,
        kind:'settlement',method:'other',paidOn:day,historyComplete:true,
        note:'TEST OPT 5 — simulation sans transfert',documentIds:[]},id);
      assert(entry.paymentId);
      await command(owners.get(id),'payment','confirm',{paymentId:entry.paymentId,historyComplete:true},id);
    }
    const settled=await payments(client);
    assert(settled.lots.every(l=>l.payments.length===1 && String(l.summary.balanceMillimes)==='0'
      && Number(l.summary.confirmedMillimes)===Number(l.summary.revisedMillimes)));
    await photos(client,section('versements'),'04-soldes');
    stage='réception';
    await command(client,'reception','set_rule',{projectId,rule:'agreement'},projectId);
    for(const {awardItemId:id} of base.lots){
      const prepared=await command(owners.get(id),'reception','prepare',{awardItemId:id,receivedOn:day,
        warranties:[],notes:'Simulation DEV OPT 5 sans signature réelle'},id);
      const receptionId=prepared.lots.find(l=>l.awardItemId===id).reception.id;
      await command(client,'reception','confirm',{receptionId},id);
    }
    const {closure,lots}=await receipts(client);
    assert(lots.length===9 && lots.every(l=>l.reception && String(l.money.balanceMillimes)==='0'));
    assert(closure.canClose && closure.remaining.lots===9 && Object.entries(closure.remaining).every(([k,v])=>k==='lots'||Number(v)===0));
    await photos(client,section('reception'),'05-reception');
    stage='clôture';
    await command(client,'reception','close',{projectId},projectId);
  }
  for(const [actor,label] of [[client,'06-client'],[a,'07-artisan-a'],[b,'08-artisan-b']]){
    await photos(actor,section('reception'),label);
    await actor.page.getByTestId('project-closed').waitFor();
  }
  await photos(client,summary,'09-fin');
  assert((await client.page.getByTestId('project-hero').innerText()).includes('Terminé'));
  console.log('Clôture vérifiée');
} catch {
  console.error('Échec contrôlé',stage);
  process.exitCode=1;
} finally {
  await browser.close();
}
