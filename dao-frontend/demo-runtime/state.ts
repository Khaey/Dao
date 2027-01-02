// État de la visite : saisies fictives gardées en mémoire par la page hôte, le temps de changer de rôle.
// Rien n'est enregistré : « Recommencer », 15 minutes ou un rechargement remettent tout à zéro.
import type { EngineeringState } from './engineering';
import type { StoredChoice } from './materials';
type Bid={status:'draft'|'submitted';createdAt:string;submittedAt:string|null;validUntil?:string|null;terms?:string|null;materials?:string|null;
  items:Record<string,{price:number;days:number;included:string;excluded:string}>};
type State={
  progress:number;officialProgress:number;scope:'pending'|'accepted'|'rejected';counter:'pending'|'accepted'|'declined';
  messages:{id:string;talk:string;by:'client'|'artisan';body:string;at:string}[];events:Record<string,unknown>[];answers:Record<string,import('../lib/site-photos').JournalObservation[]>;read:string[];
  bids:Record<string,Bid>;awards:Record<string,string>;invitations:Record<string,string>;
  reviews:Record<string,{rating:number;comment:string;at:string}>;
  engineering?:EngineeringState;choices?:StoredChoice[];photos?:Record<string,string>;
  tickets:{id:string;role:string;subject:string;category:string;bodies:string[];at:string}[];
};
const initial:State={progress:60,officialProgress:0,scope:'pending',counter:'pending',messages:[],events:[],answers:{},read:[],awards:{},invitations:{},reviews:{},tickets:[],
  bids:{
    100000:{status:'submitted',createdAt:'2026-12-08T09:00:00Z',submittedAt:'2026-12-09T14:20:00Z',items:{sol:{price:9850000,days:11,included:'Dépose, ragréage et pose du grès 80 × 80 sur 74 m²',excluded:'Fourniture des plinthes'}}},
    900000:{status:'submitted',createdAt:'2026-12-19T09:00:00Z',submittedAt:'2026-12-19T16:45:00Z',items:{sol:{price:19400000,days:18,included:'Dépose, granit poli et nez de marche antidérapants',excluded:'Reprise de la porte d’entrée'}}},
    800000:{status:'draft',createdAt:'2026-12-20T17:00:00Z',submittedAt:null,items:{sol:{price:7650000,days:8,included:'Dépose, étanchéité sous faïence et pose, joints compris',excluded:''}}}}};
function restored():State {
  try { return {...initial,...JSON.parse(document.getElementById('root')!.dataset.state||'{}')}; }
  catch { return initial; }
}
export const state=restored();
export function save(){
  state.messages=state.messages.slice(-30);
  state.events=state.events.slice(0,30);
  state.tickets=state.tickets.slice(0,10);
  state.read=[...new Set(state.read)].slice(-60);
  parent.postMessage({state:JSON.stringify(state)},'*');
}
