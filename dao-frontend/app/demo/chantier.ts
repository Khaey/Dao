import type { ProjectToday, TodayLot } from '../../../dao-backend/src/project-journey/today';
import type { BudgetSnapshot } from '../../components/execution-native/ProjectBudget';
import type { GanttRow } from '../../components/execution-native/gantt-model';
import type { DelaysSnapshot } from '../../components/execution-native/ScheduleDelays';

// Simulation déterministe, en millimes. Aucun accès aux tables de prix ou aux dossiers.
export const title = 'Villa Jasmin · Sousse';
export const today = '2026-12-22';
export const artisan = 'Atelier Mosaïque';
export const envelope = 350000000;
// Illustrations locales, jamais présentées comme des prises de vue du chantier réel.
export const gallery = [
  ['terrasse','sol','Terrasse · finition proposée','12-21'],
  ['sejour','sol','Séjour · sens de pose retenu','12-19'],
  ['cuisine','alu','Cuisine · emplacement du vitrage','12-18'],
  ['chambre','sol','Chambre · choix du sol mat','12-16'],
  ['sdb','eau','Salle de bains · implantation des appareils','12-15'],
  ['piece','platre','Plafond du salon · inspiration','12-13'],
  ['plans','sol','Plans de pose · Indice B','12-07'],
  ['refaire','enduits','Murs intérieurs · finition de référence','12-03'],
  ['facade','alu','Façade · teinte des châssis','11-22'],
  ['etage','electricite','Étage · points lumineux à prévoir','11-14'],
  ['r1','structure','Volume du R+1 · référence','10-10'],
  ['visite','structure','Visite de chantier','10-10'],
  ['garage','structure','Garage · ouverture à réserver','09-03'],
  ['structure','structure','Gros œuvre en cours','08-05'],
  ['terrain','etudes','Terrain · implantation initiale','04-22'],
].map(([id,lot,name,day])=>({id,lot,name,date:'2026-'+day}));
export const illustrations: Record<string,string> = Object.fromEntries(gallery.map(({id})=>
  [id,'/simulateur/'+(id==='structure'?'chantier':id==='visite'?'analyse':id)+'.webp']));

export const stages = [
  ['terrassement','Terrassement et fondations','Sahel Bâtiment',42500,100,42500,'2026-05-04','2026-06-02','Fouilles, semelles et dalle du rez-de-chaussée'],
  ['structure','Gros œuvre R+1','Sahel Bâtiment',114000,100,108000,'2026-06-03','2026-10-10','Poteaux, planchers, escalier et maçonnerie'],
  ['toiture','Étanchéité de la toiture','Cap Étanche',12500,100,12500,'2026-10-12','2026-10-27','Test de mise en eau effectué'],
  ['eau','Plomberie et sanitaires','Aqua Maison',21800,70,12000,'2026-10-19','2027-01-21','Réseaux encastrés posés, appareils à installer'],
  ['electricite','Électricité','Lumière du Sahel',18400,75,10500,'2026-10-23','2027-01-25','Câblage terminé, tableau en cours'],
  ['alu','Menuiserie aluminium','Fenêtres du Sud',27800,80,15500,'2026-11-18','2026-12-28','Baies posées, vitrages de la cuisine attendus'],
  ['sol','Carrelage intérieur','Atelier Mosaïque',16200,60,8100,'2026-12-07','2027-01-12','Grès cérame mat 60 × 60, fourniture et pose sur 150 m²'],
  ['peinture','Peinture intérieure','Couleur Jasmin',14900,0,0,'2027-01-13','2027-02-10','Préparation des murs et deux couches'],
  ['bois','Cuisine et portes','Bois & Cuisine',25400,0,0,'2027-02-11','2027-03-08','Cuisine équipée hors électroménager et huit portes'],
  ['etudes','Études et implantation','Bureau Atlas',5600,100,5600,'2026-04-20','2026-05-02','Relevé et implantation de la villa'],
  ['enduits','Enduits intérieurs','Sahel Finitions',7400,100,7400,'2026-11-02','2026-12-05','Dressage et finition avant peinture'],
  ['platre','Faux plafonds','Staff du Sahel',6800,65,3400,'2026-12-02','2027-01-08','Séjour et dégagements de l’étage'],
  ['clim','Climatisation','Air du Sud',9600,40,2400,'2026-11-05','2027-02-05','Préinstallation et pose des unités'],
  ['metal','Ferronnerie','Fer & Ligne',5200,0,0,'2027-01-15','2027-02-04','Garde-corps et main courante'],
  ['jardin','Jardin et arrosage','Jardins du Sahel',3400,0,0,'2027-03-09','2027-03-19','Massifs, olivier et réseau goutte à goutte'],
] as const;
export type StageRow = readonly [string,string,string,number,number,number,string,string,string];
export type OfferRow = readonly [company:string,price:number,days:number,included:string,excluded:string];
export type LotDraft = { slug:string; title:string; scope:string; budget:number|null; start:string; winner?:string; offers:readonly OfferRow[] };
export type Site = { base:number; title:string; place:string; client:string; type:string; surface:number; stage:'not_started'|'in_progress'|'completed';
  status:'draft'|'published'; review?:'dao_review'; createdAt:string; about:string; envelope:number|null; estimate:readonly [number,number];
  stages:readonly StageRow[]; gallery:typeof gallery; lots?:LotDraft[]; deadline?:number; start?:string; closed?:boolean; projectId?:string; publicationId?:string };
export function scenario(isClient: boolean, progress: number, site: Site, awarded: readonly StageRow[], progressAt?: string) {
  const jasmin = site.base === 0;
  const rows: StageRow[] =
    [...site.stages,...awarded].filter(row => isClient || row[2] === artisan).sort((a,b)=>a[6].localeCompare(b[6]));
  const photos = site.gallery.filter(p => p.id !== 'plans' && rows.some(r => r[0] === p.lot));
  const lots: TodayLot[] = rows.map(([id, name, company, amount, initial,,,_end]) => {
    const percent = jasmin && id === 'sol' ? progress : initial;
    return { award_item_id:id, request_id:id, title:name, contractor_name:company,
      agreed_millimes:Math.round(amount * 1000), percent,
      status:percent === 100 ? 'completed' : percent ? 'in_progress' : 'not_started',
      progress_at:jasmin && id === 'sol' && progressAt ? progressAt : percent ? (percent === 100 && !(jasmin && id === 'sol') ? _end : today) : null,
      evidence_count:photos.filter(p => p.lot === id).length };
  });
  const total = lots.reduce((v,l) => v + l.agreed_millimes,0);
  const paid = rows.reduce((v,r) => v + r[5]*1000,0);
  const data: ProjectToday = {
    project_id:'jasmin', lots, lots_total:lots.length, weighted_by:'agreed_millimes',
    global_percent:Math.round(lots.reduce((v,l) => v + l.agreed_millimes*l.percent,0)/(total || 1)),
    lots_running:lots.filter(l => l.status === 'in_progress').length, lots_done:lots.filter(l => l.percent === 100).length,
    decisions_pending:0,
    latest_proofs:photos.map(p => ({ created_at:p.date, document_id:p.id, name:p.name, mime_type:'image/webp', award_item_id:p.lot })),
  };
  const delays: DelaysSnapshot = { projectId:'jasmin', items:isClient && jasmin ? [{
    subjectKind:'activity_revision', subjectId:'alu', awardItemId:'alu', title:'Vitrages de la cuisine',
    previousDate:'2026-12-24', newDate:'2026-12-28', daysLate:4, at:'2026-12-19', cause:'materials_supply',
    comment:'Livraison décalée', causeRole:'contractor', causeAt:'2026-12-19', history:[], canRecord:false,
  }] : [], summary:isClient && jasmin ? [{cause:'materials_supply',count:1,days:4}] : [] };
  const gantt: GanttRow[] = rows.map(([id,name,company,,,,start,end],i) => ({
    id, kind:'lot', level:0, requestId:id, title:name, contractor:company,
    bar:{start,end,source:'recorded',sourceLabel:'Dates prévues'}, baseline:{start,end:id === 'alu' ? '2026-12-24' : end},
    observed:null, progress:{percent:lots[i].percent,at:lots[i].progress_at ?? today},
    critical:false,floatDays:null,finishVarianceDays:id === 'alu' ? 4 : 0,incomplete:false,inCycle:false,milestones:[],
  }));
  const budget: BudgetSnapshot = {
    projectId:'jasmin',nonContractual:true,planned:{available:site.estimate[1] > 0,approved:site.estimate[1] > 0,mode:'reference',referenceDate:'2026-04-15',
      coverage:{status:'complete',pricedLines:rows.length*3,totalLines:rows.length*3},totals:{htMinMinor:null,htMaxMinor:null,ttcMinMinor:site.estimate[0],ttcMaxMinor:site.estimate[1]}},
    awarded:{count:lots.length,amountMillimes:String(total)},acceptedChanges:{acceptedCount:0,netMillimes:'0',plusMillimes:'0',minusMillimes:'0'},
    paidMillimes:paid,balanceMillimes:total-paid,revisedAwardedMillimes:String(total),situations:{byStatus:{},quantityOnly:true},
    lots:lots.map(l => ({requestId:l.request_id,title:l.title,status:l.status,clientBudgetMillimes:null,
      coverage:{totalItems:3,pricedItems:3,status:'complete'},awarded:{awardItemId:l.award_item_id,contractorName:l.contractor_name,
        amountMillimes:String(l.agreed_millimes),netChangesMillimes:'0',acceptedPriceChanges:0,pendingScopeChanges:0,revisedMillimes:String(l.agreed_millimes)}})),
  };
  return { rows, data, delays, photos, gantt, budget, total };
}
