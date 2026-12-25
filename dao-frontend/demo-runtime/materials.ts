// Choix des matériaux de la visite : mêmes règles que la base, en mémoire. Rien n'est envoyé ni enregistré.
import type { MaterialChoice, MaterialChoices, MaterialOption } from '../lib/material-choices';
import { projectIdOf, sites } from './sites';
import type { Site } from '../app/demo/chantier';
import { save, state } from './state';

type Row=Record<string,any>;
export type StoredChoice=Pick<MaterialChoice,'id'|'title'|'deadline'|'state'|'round'|'chosenOptionId'|'request'|'createdAt'|'updatedAt'|'options'>;
const option=(id:string,name:string,photoUrl:string|null,supplementMillimes='0',advised=false):MaterialOption=>({id,name,supplementMillimes,documentId:photoUrl?id:null,photoUrl,advised});
const ago=(days:number)=>new Date(Date.now()-days*864e5).toISOString();
export const initialChoices=():StoredChoice[]=>[
  {id:'00000000-0000-4000-8000-000000093601',title:'Carrelage du couloir',deadline:ago(-14).slice(0,10),state:'open',round:1,chosenOptionId:null,request:null,createdAt:ago(2),updatedAt:ago(2),options:[
    option('a','Grès sable mat, 60 × 60 cm','/simulateur/mat-sable.webp','0',true),option('b','Grès effet bois, 20 × 120 cm','/simulateur/mat-bois.webp','480000'),option('c','Grès effet marbre, 80 × 80 cm','/simulateur/mat-marbre.webp','720000')]},
  {id:'00000000-0000-4000-8000-000000093602',title:'Faïence de la salle de bains',deadline:null,state:'ordered',round:1,chosenOptionId:'a',request:null,createdAt:ago(15),updatedAt:ago(12),options:[
    option('a','Faïence blanche mate, 10 × 25 cm','/simulateur/mat-faience.webp'),option('b','Faïence effet marbre, 30 × 60 cm','/simulateur/mat-marbre.webp','260000')]}];
const list=()=>state.choices??=initialChoices();

export function materials(site:Site,lot:{id:string;title:string}|undefined,client:boolean):MaterialChoices {
  const mine=lot&&site===sites[0];
  return {projectId:projectIdOf(site),maxOptions:4,canPropose:!client&&Boolean(mine),lots:lot?[{awardItemId:lot.id,title:lot.title,viewerRole:client?'client':'contractor'}]:[],
    choices:mine?list().map(c=>({...c,awardItemId:lot.id,lotTitle:lot.title,canChoose:client&&c.state==='open',canReopen:client&&c.state==='chosen',canOrder:!client&&c.state==='chosen',
      canUndoOrder:!client&&c.state==='ordered',canRepropose:!client&&c.state==='more',canWithdraw:!client&&(c.state==='open'||c.state==='more')})):[]};
}
export function materialDecisions(client:boolean):Row[] {
  return list().filter(c=>c.state==='open'||c.state==='more'||(c.state==='chosen'&&!client)).map(c=>({kind:'material_choice',id:c.id,title:c.title,since:c.updatedAt,target:'choice',mine:(c.state==='open')===client,
    detail:c.state==='open'?c.options.length+' options'+(c.deadline?' · avant le '+new Date(c.deadline+'T12:00:00').toLocaleDateString('fr-FR',{day:'numeric',month:'long'}):'')
      :c.state==='more'?'Le Client demande d’autres options':'Choix du Client : '+c.options.find(o=>o.id===c.chosenOptionId)!.name}));
}
/** Photo de la visite : réduite et gardée dans la page. */
export async function keepPhoto(path:string,blob:Blob){
  const image=await createImageBitmap(blob), scale=Math.min(1,480/image.width), canvas=document.createElement('canvas');
  canvas.width=image.width*scale;canvas.height=image.height*scale;canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height);
  state.photos={...state.photos,[path]:canvas.toDataURL('image/jpeg',.7)};save();
}
/** false : commande refusée. */
export function materialCommand(body:Row,client:boolean):boolean {
  const at=new Date().toISOString(), c=list().find(x=>x.id===body.choiceId), from=(s:string,forClient:boolean)=>client===forClient&&c?.state===s;
  const sent=()=>({title:String(body.title),deadline:body.deadline??null,state:'open' as const,chosenOptionId:null,request:null,updatedAt:at,
    options:(body.options as Row[]).map(o=>option(crypto.randomUUID(),String(o.name).slice(0,80),state.photos?.[o.documentId]??null,String(o.supplementMillimes),Boolean(o.advised)))});
  if(body.action==='propose'&&!client)state.choices=[{id:crypto.randomUUID(),round:1,createdAt:at,...sent()},...list()].slice(0,8);
  else if(body.action==='repropose'&&from('more',false))Object.assign(c!,sent(),{round:c!.round+1});
  else if(body.action==='choose'&&from('open',true)&&c!.options.some(o=>o.id===body.optionId))Object.assign(c!,{state:'chosen',chosenOptionId:body.optionId,updatedAt:at});
  else if(body.action==='more'&&from('open',true))Object.assign(c!,{state:'more',request:String(body.request).slice(0,500),updatedAt:at});
  else if(body.action==='reopen'&&from('chosen',true))Object.assign(c!,{state:'open',chosenOptionId:null,updatedAt:at});
  else if(body.action==='order'&&from('chosen',false))Object.assign(c!,{state:'ordered',updatedAt:at});
  else if(body.action==='undo_order'&&from('ordered',false))Object.assign(c!,{state:'chosen',updatedAt:at});
  else if(body.action==='withdraw'&&(from('open',false)||from('more',false)))state.choices=list().filter(x=>x!==c);
  else return false;
  save();return true;
}
