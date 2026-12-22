import type { ProjectToday, TodayLot } from '../../../dao-backend/src/project-journey/today';
import type { BudgetSnapshot } from '../../components/execution-native/ProjectBudget';
import type { GanttRow } from '../../components/execution-native/gantt-model';
import type { DelaysSnapshot } from '../../components/execution-native/ScheduleDelays';

// Simulation déterministe, en millimes. Aucun accès aux tables de prix ou aux dossiers.
export const title = 'Villa Jasmin · Sousse';
export const today = '2026-12-22';
export const artisan = 'Atelier Mosaïque';
export const envelope = 320000000;
export const illustrations: Record<string, string> = {
  structure: '/simulateur/chantier.webp', visite: '/simulateur/analyse.webp',
  terrasse: '/simulateur/terrasse.webp', plans: '/simulateur/plans.webp',
};
const stages = [
  ['terrassement','Terrassement et fondations','Sahel Bâtiment',42500,100,42500,'2026-05-04','2026-06-02','Fouilles, semelles et dalle du rez-de-chaussée'],
  ['structure','Gros œuvre R+1','Sahel Bâtiment',114000,100,108000,'2026-06-03','2026-10-10','Poteaux, planchers, escalier et maçonnerie'],
  ['toiture','Étanchéité de la toiture','Cap Étanche',12500,100,12500,'2026-10-12','2026-10-27','Test de mise en eau effectué'],
  ['eau','Plomberie et sanitaires','Aqua Maison',21800,70,12000,'2026-10-19','2027-01-21','Réseaux encastrés posés, appareils à installer'],
  ['electricite','Électricité','Lumière du Sahel',18400,75,10500,'2026-10-23','2027-01-25','Câblage terminé, tableau en cours'],
  ['alu','Menuiserie aluminium','Fenêtres du Sud',27800,80,15500,'2026-11-18','2026-12-28','Baies posées, vitrages de la cuisine attendus'],
  ['sol','Carrelage intérieur','Atelier Mosaïque',16200,60,8100,'2026-12-07','2027-01-12','Grès cérame mat 60 × 60, fourniture et pose sur 150 m²'],
  ['peinture','Peinture intérieure','Couleur Jasmin',14900,0,0,'2027-01-13','2027-02-10','Préparation des murs et deux couches'],
  ['bois','Cuisine et portes','Bois & Cuisine',25400,0,0,'2027-02-11','2027-03-08','Cuisine équipée hors électroménager et huit portes'],
] as const;
export type Quote = { amount: number; status: 'pending' | 'accepted' | 'declined' };
export function scenario(isClient: boolean, progress: number, decision: string, quote?: Quote) {
  const rows: (readonly [string,string,string,number,number,number,string,string,string])[] =
    stages.filter(row => isClient || row[2] === artisan);
  if (quote?.status === 'accepted') rows.push(['terrasse','Pose sur terrasse',artisan,quote.amount / 1000,0,0,'2027-01-13','2027-01-19','40 m² de carrelage antidérapant, pose seule']);
  const photos = [
    { id: 'terrasse', lot: 'sol', name: 'Terrasse · finition proposée', date: '2026-12-21' },
    { id: 'visite', lot: 'structure', name: 'Visite de chantier', date: '2026-10-10' },
    { id: 'structure', lot: 'structure', name: 'Gros œuvre en cours', date: '2026-08-05' },
  ].filter(p => rows.some(r => r[0] === p.lot));
  const lots: TodayLot[] = rows.map(([id, name, company, amount, initial,,,_end]) => {
    const percent = id === 'sol' ? progress : initial;
    return { award_item_id:id, request_id:id, title:name, contractor_name:company,
      agreed_millimes:Math.round(amount * 1000), percent,
      status:percent === 100 ? 'completed' : percent ? 'in_progress' : 'not_started',
      progress_at:percent ? (percent === 100 && id !== 'sol' ? _end : today) : null,
      evidence_count:photos.filter(p => p.lot === id).length };
  });
  const total = lots.reduce((v,l) => v + l.agreed_millimes,0);
  const paid = rows.reduce((v,r) => v + r[5]*1000,0);
  const data: ProjectToday = {
    project_id:'jasmin', lots, lots_total:lots.length, weighted_by:'agreed_millimes',
    global_percent:Math.round(lots.reduce((v,l) => v + l.agreed_millimes*l.percent,0)/total),
    lots_running:lots.filter(l => l.status === 'in_progress').length, lots_done:lots.filter(l => l.percent === 100).length,
    decisions_pending:isClient ? Number(!decision) + Number(quote?.status === 'pending') : 0,
    latest_proofs:photos.map(p => ({ created_at:p.date, document_id:p.id, name:p.name, mime_type:'image/webp', award_item_id:p.lot })),
  };
  const delays: DelaysSnapshot = { projectId:'jasmin', items:isClient ? [{
    subjectKind:'activity_revision', subjectId:'alu', awardItemId:'alu', title:'Vitrages de la cuisine',
    previousDate:'2026-12-24', newDate:'2026-12-28', daysLate:4, at:'2026-12-19', cause:'materials_supply',
    comment:'Livraison décalée', causeRole:'contractor', causeAt:'2026-12-19', history:[], canRecord:false,
  }] : [], summary:isClient ? [{cause:'materials_supply',count:1,days:4}] : [] };
  const gantt: GanttRow[] = rows.map(([id,name,company,,,,start,end],i) => ({
    id, kind:'lot', level:0, requestId:id, title:name, contractor:company,
    bar:{start,end:id === 'alu' ? '2026-12-24' : end,source:'recorded',sourceLabel:'Dates prévues'}, baseline:{start,end:id === 'alu' ? '2026-12-24' : end},
    observed:null, progress:{percent:lots[i].percent,at:lots[i].progress_at ?? today},
    critical:false,floatDays:null,finishVarianceDays:id === 'alu' ? 4 : 0,incomplete:false,inCycle:false,milestones:[],
  }));
  const budget: BudgetSnapshot = {
    projectId:'jasmin',nonContractual:true,planned:{available:true,approved:true,mode:'reference',referenceDate:'2026-04-15',
      coverage:{status:'complete',pricedLines:9,totalLines:9},totals:{htMinMinor:null,htMaxMinor:null,ttcMinMinor:285000000,ttcMaxMinor:315000000}},
    awarded:{count:lots.length,amountMillimes:String(total)},acceptedChanges:{acceptedCount:0,netMillimes:'0',plusMillimes:'0',minusMillimes:'0'},
    paidMillimes:paid,balanceMillimes:total-paid,revisedAwardedMillimes:String(total),situations:{byStatus:{},quantityOnly:true},
    lots:lots.map(l => ({requestId:l.request_id,title:l.title,status:l.status,clientBudgetMillimes:null,
      coverage:{totalItems:1,pricedItems:1,status:'complete'},awarded:{awardItemId:l.award_item_id,contractorName:l.contractor_name,
        amountMillimes:String(l.agreed_millimes),netChangesMillimes:'0',acceptedPriceChanges:0,pendingScopeChanges:0,revisedMillimes:String(l.agreed_millimes)}})),
  };
  return { rows, data, delays, photos, gantt, budget, total };
}
