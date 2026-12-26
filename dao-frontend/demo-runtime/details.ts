import { artisan, stages, today, type Site, type StageRow } from '../app/demo/chantier';
import type { PaymentsSnapshot, LotPayment } from '../components/payments/model';
import type { ReceptionSnapshot } from '../components/reception/model';
import type { ProjectToday } from '../../dao-backend/src/project-journey/today';

export const key = (n:number) => '00000000-0000-4000-8000-'+String(n).padStart(12,'0');
// IDs already used by the interactive quote and the floor progress form stay stable.
export const ids = (id:string) => {
  const index = stages.findIndex(row=>row[0]===id);
  if(id==='terrasse') return 1000;
  if(index<0) throw new Error('Lot de démonstration inconnu');
  return 100*(index<9 ? index+1 : index+2);
};

export const tasks:Record<typeof stages[number][0] | 'terrasse',string[]>={
  etudes:['Relevé des limites du terrain','Plans de structure','Implantation des axes'],
  terrassement:['Fouilles en rigoles','Semelles et longrines','Dallage du rez-de-chaussée'],
  structure:['Poteaux et poutres','Plancher haut et escalier','Maçonnerie de l’étage'],
  toiture:['Formes de pente','Membrane et relevés','Essai de mise en eau'],
  eau:['Distribution eau chaude et froide','Évacuations et essais','Pose des appareils sanitaires'],
  electricite:['Gaines et boîtes','Tirage des câbles','Tableau et appareillage'],
  alu:['Prise de cotes','Pose des baies du séjour','Vitrages de la cuisine'],
  sol:['Préparation et calepinage','Pose du grès mat 60 × 60','Joints et nettoyage final'],
  peinture:['Ponçage des supports','Couche d’impression','Deux couches de finition'],
  bois:['Fabrication des caissons','Montage de la cuisine','Pose de huit portes'],
  enduits:['Préparation des supports','Dressage des murs','Contrôle de planéité'],
  platre:['Ossature du séjour','Habillage et réservations','Bandes et raccords'],
  clim:['Liaisons frigorifiques','Évacuation des condensats','Pose et essais des unités'],
  metal:['Gabarit de l’escalier','Fabrication du garde-corps','Fixation et contrôle'],
  jardin:['Préparation des massifs','Réseau goutte à goutte','Plantation de l’olivier'],
  terrasse:['Contrôle des pentes','Pose antidérapante','Joints extérieurs'],
};
export function workLabels(id:string){
  return tasks[id as keyof typeof tasks];
}

export const exchanges = [
  ['12-03','client','Le grès mat du séjour est réservé. Quelle quantité faut-il prévoir pour les découpes ?'],
  ['12-04','artisan','Pour 150 m² nets, je conseille 165 m² avec les coupes et la réserve.'],
  ['12-05','client','C’est commandé. Les cartons resteront dans le garage.'],
  ['12-07','artisan','Le plan de pose indice B est dans le dossier. On commence dans le séjour.'],
  ['12-08','client','Gardons le même axe de pose jusqu’au couloir.'],
  ['12-09','artisan','Axe reporté. Le seuil de la cuisine sera aligné avec la porte.'],
  ['12-12','artisan','Les premiers 30 m² sont posés. On laisse sécher avant de circuler.'],
  ['12-14','client','L’électricien peut-il accéder au tableau demain ?'],
  ['12-15','artisan','Oui, par le garage. Le passage est protégé.'],
  ['12-17','artisan','60 m² posés. Le joint gris clair est prêt pour validation.'],
  ['12-18','client','Je valide le gris clair. Merci de garder deux cartons pour les réparations.'],
  ['12-19','artisan','C’est noté. Je termine les chambres avant de passer au dégagement.'],
];

export function chronology(site:Site,rows:readonly StageRow[]) {
  return rows.flatMap(([id,,company,,pct,,start,end])=>{
    if(!pct)return [];
    const n=site.base+ids(id), floor=site.base===0&&id==='sol';
    const actor_id=company===artisan?key(3):key(n+12);
    const until=pct===100?end:today;
    const common={award_item_id:key(n+1),actor_id,observations:[],evidence:[]};
    const at=(ratio:number)=>new Date(Date.parse(start)+(Date.parse(until)-Date.parse(start))*ratio).toISOString().slice(0,10);
    return [
      {...common,id:key(n+13),kind:'intervention',created_at:start+'T08:00:00Z',work_date:start,
        note:company+' · '+workLabels(id)[0]},
      ...[1,2].map(step=>{
        const date=at(step/3);
        const percent=Math.round(pct*step/3);
        return {...common,id:key(n+13+step),kind:'progress',created_at:date+'T16:00:00Z',
          status:'in_progress',percent,note:floor?(percent*1.5)+' m² posés sur 150 m²':company+' · point d’étape sur le lot'};
      }),
      {...common,id:key(n+16),kind:'intervention',created_at:at(.8)+'T10:00:00Z',work_date:at(.8),
        note:company+' · '+workLabels(id)[1]},
    ];
  });
}

export function ledger(site:Site,rows:readonly StageRow[],data:ProjectToday,client:boolean):PaymentsSnapshot {
  return {projectId:data.project_id,declarativeOnly:true,moneyMoved:false,debtCreated:false,
    lots:data.lots.map((l,index)=>{
      const row=rows[index];
      const n=site.base+ids(row[0]), paid=row[5]*1000, amount=l.agreed_millimes;
      const advance=paid?Math.min(paid,Math.round(amount*.25/100000)*100000):0;
      const payments:LotPayment[]=[advance,paid-advance].flatMap((value,i)=>{
        if(!value)return [];
        const paidOn=i?(row[4]===100?row[7]:'2026-12-20'):row[6];
        const declaredAt=paidOn+'T09:00:00Z';
        return [{id:key(n+20+i),state:'confirmed' as const,kind:i?'settlement' as const:'advance' as const,amountMillimes:String(value),
          paidOn,method:'transfer' as const,note:(i?'Règlement':'Avance')+' · '+row[1],declaredAt,installmentNo:null,replacesId:null,
          pendingCancel:null,documents:[],history:[{event:'declared',role:'client' as const,at:declaredAt,reason:null},
            {event:'confirmed',role:'contractor' as const,at:paidOn+'T14:00:00Z',reason:null}],
          canConfirm:false,canDispute:false,canCorrect:false,canWithdraw:false,canAttach:false,canRequestCancel:false,canAnswerCancel:false}];
      });
      return {awardItemId:l.award_item_id,awardId:key(n+4),requestId:l.request_id,title:l.title,contractorName:l.contractor_name,
        active:true,viewerRole:client?'client':'contractor',canDeclare:false,canStateHistory:false,canAnswerHistory:false,installments:null,payments,
        summary:{agreedMillimes:String(amount),netChangesMillimes:'0',acceptedChanges:0,revisedMillimes:String(amount),
          confirmedMillimes:String(paid),confirmedCount:payments.length,advanceMillimes:String(advance),settlementMillimes:String(paid-advance),
          pendingMillimes:'0',pendingCount:0,disputedMillimes:'0',disputedCount:0,
          history:{state:'complete',role:'contractor',at:today,reason:null},paidMillimes:String(paid),balanceMillimes:String(amount-paid),maxBalanceMillimes:String(amount-paid),
          works:{situations:0,valuedMillimes:null,unpricedLines:0,duplicatedLines:0,overQuantityLines:0,indicative:true}}};
    })};
}

/** Réception de démonstration : les lots terminés ont un procès-verbal accepté, les autres l'attendent. Lecture seule. */
export function receptions(money:PaymentsSnapshot,rows:readonly StageRow[],client:boolean):ReceptionSnapshot {
  const lots=money.lots.map((lot,index)=>{
    const row=rows[index], done=row[4]===100, on=row[7];
    const amounts={revisedMillimes:lot.summary.revisedMillimes,confirmedMillimes:lot.summary.confirmedMillimes,balanceMillimes:lot.summary.balanceMillimes};
    const endsOn=(Number(on.slice(0,4))+1)+on.slice(4);
    return {awardItemId:lot.awardItemId,awardId:lot.awardId,title:lot.title,contractorName:lot.contractorName,active:true,viewerRole:client?'client' as const:'contractor' as const,
      openReserves:[],reserveCount:0,money:amounts,done,canPrepare:false,previous:[],
      reception:done?{id:lot.awardItemId,reference:'PV-'+lot.awardItemId.slice(-8),state:'confirmed' as const,preparedAt:on+'T09:00:00Z',preparedBy:'contractor' as const,confirmedAt:on+'T15:00:00Z',outdated:false,
        content:{receivedOn:on,outcome:'without_reserves' as const,warranties:[{label:'Travaux du lot',months:12,endsOn}],notes:null,money:amounts},reserves:[],reservesSince:0,documents:[],
        events:[{event:'prepared',role:'contractor' as const,at:on+'T09:00:00Z',reason:null},{event:'confirmed',role:'client' as const,at:on+'T15:00:00Z',reason:null}],
        canEdit:false,canConfirm:false,canDispute:false,canWithdraw:false,canAttach:false}:null};
  });
  const missing=lots.filter(l=>!l.done).length;
  return {projectId:money.projectId,rule:'agreement',lots,closure:{closed:false,at:null,reason:null,canSetRule:false,canClose:false,canReopen:false,
    remaining:client?{lots:lots.length,withoutReception:missing,openReserves:0,unknownBalance:0,unsettled:lots.filter(l=>l.money.balanceMillimes!=='0').length,pendingPayments:0}:null}};
}
